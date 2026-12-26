<?php

class WorkflowRunner
{
    public function __construct(private Database $db)
    {
    }

    public function launch(array $workflow, ?int $runId = null, bool $resume = false, ?int $jobId = null): void
    {
        $workflowId = (int)($workflow['id'] ?? 0);
        $projectId = (int)($workflow['project_id'] ?? 0);
        if ($workflowId <= 0 || $projectId <= 0) {
            return;
        }
        if (!$resume && $this->slotTaken()) {
            $this->db->loopWrite(null, $projectId, 'heartbeat', 'process', 'Workflow ' . $workflowId . ' not started · another run is active');
            return;
        }
        $php = PHP_BINARY !== '' ? PHP_BINARY : 'php';
        $script = dirname(__DIR__) . '/bin/run-workflow.php';
        $log = app_config()['data_dir'] . '/workflow-run.log';
        $cmd = 'nohup ' . escapeshellarg($php) . ' ' . escapeshellarg($script) . ' ' . $workflowId . ' ' . (int)($runId ?? 0) . ' ' . (int)($jobId ?? 0);
        $lines = [];
        exec($cmd . ' >> ' . escapeshellarg($log) . ' 2>&1 < /dev/null & echo $!', $lines);
        $pid = (int)trim((string)($lines[0] ?? '0'));
        if ($pid <= 0) {
            $this->db->loopWrite(null, $projectId, 'heartbeat', 'process', 'Workflow ' . $workflowId . ' did not start');
            return;
        }
        $this->db->setSetting('workflow_run_pid', (string)$pid);
        $this->db->loopWrite(null, $projectId, 'heartbeat', 'process', 'Workflow ' . $workflowId . ' started in the background');
    }

    public function run(int $workflowId, ?int $runId = null, ?int $jobId = null): void
    {
        $workflow = $this->db->workflow($workflowId);
        if (!$workflow) {
            return;
        }
        $projectId = (int)$workflow['project_id'];
        $project = $this->db->project($projectId);
        if (!$project) {
            return;
        }
        if ($this->db->runStopRequested($projectId) || $this->db->heartbeatPaused($projectId)) {
            $this->db->loopWrite(null, $projectId, 'heartbeat', 'process', 'Workflow ' . $workflowId . ' not started · stopped');
            return;
        }
        if ($runId) {
            $run = $this->db->workflowRun($runId);
            if (!$run || (int)$run['workflow_id'] !== $workflowId) {
                return;
            }
        } else {
            $run = $this->db->insertWorkflowRun($workflowId, $projectId);
            $runId = (int)$run['id'];
        }
        if (($run['status'] ?? '') === 'waiting') {
            return;
        }
        if ($jobId !== null && $jobId > 0) {
            $this->db->touchJob($jobId);
        } else {
            $jobId = $this->db->startJob('workflow', $projectId, [
                'workflow_id' => $workflowId,
                'run_id' => $runId,
            ], $workflowId);
        }
        $this->db->loopWrite($jobId, $projectId, 'orchestrator', 'process', 'Workflow ' . $workflowId . ' run ' . $runId . ' started');
        try {
            $this->walk($workflow, $runId, $project, $jobId);
            $fresh = $this->db->workflowRun($runId);
            $status = (string)($fresh['status'] ?? '');
            if ($status === 'waiting') {
                $this->db->finishJob($jobId);
                $this->db->loopWrite($jobId, $projectId, 'orchestrator', 'process', 'Workflow ' . $workflowId . ' run ' . $runId . ' waiting for approval');
                return;
            }
            if ($status === 'stopped') {
                $this->db->finishJob($jobId);
                $this->db->loopWrite($jobId, $projectId, 'orchestrator', 'process', 'Workflow ' . $workflowId . ' run ' . $runId . ' stopped');
                return;
            }
            if ($fresh && $status === 'running') {
                $this->db->updateWorkflowRun($runId, [
                    'status' => 'done',
                    'finished_at' => date('Y-m-d H:i:s'),
                    'result' => (string)($fresh['result'] ?? ''),
                ]);
            }
            $this->advanceSchedule($workflow);
            $this->db->finishJob($jobId);
            $this->db->loopWrite($jobId, $projectId, 'orchestrator', 'process', 'Workflow ' . $workflowId . ' run ' . $runId . ' finished');
        } catch (Throwable $e) {
            $this->db->updateWorkflowRun($runId, [
                'status' => 'failed',
                'result' => $e->getMessage(),
                'finished_at' => date('Y-m-d H:i:s'),
            ]);
            $this->db->finishJob($jobId);
            $this->db->loopWrite($jobId, $projectId, 'orchestrator', 'process', 'Workflow ' . $workflowId . ' failed · ' . $e->getMessage());
        }
    }

    public function approve(int $runId): array
    {
        $run = $this->db->workflowRun($runId);
        if (!$run || ($run['status'] ?? '') !== 'waiting') {
            throw new InvalidArgumentException('That workflow run is not waiting for approval.');
        }
        foreach ($run['nodes'] as $node) {
            if (($node['status'] ?? '') === 'waiting') {
                $this->db->saveWorkflowRunNode($runId, (string)$node['node_key'], 'done', 'Approved.', '');
            }
        }
        $this->db->updateWorkflowRun($runId, ['status' => 'running', 'result' => 'Approved.']);
        $this->launch(['id' => (int)$run['workflow_id'], 'project_id' => (int)$run['project_id']], $runId, true);
        return $this->db->workflowRun($runId);
    }

    public function reject(int $runId): array
    {
        $run = $this->db->workflowRun($runId);
        if (!$run || ($run['status'] ?? '') !== 'waiting') {
            throw new InvalidArgumentException('That workflow run is not waiting for review.');
        }
        foreach ($run['nodes'] as $node) {
            if (($node['status'] ?? '') === 'waiting') {
                $this->db->saveWorkflowRunNode($runId, (string)$node['node_key'], 'failed', 'Rejected.', '');
            }
        }
        $this->db->updateWorkflowRun($runId, ['status' => 'stopped', 'result' => 'Rejected.', 'finished_at' => date('Y-m-d H:i:s')]);
        return $this->db->workflowRun($runId);
    }

    private function openReviewTask(array $workflow, array $node, int $runId, array $project): void
    {
        $key = (string)($node['node_key'] ?? '');
        if ($this->db->taskByWorkflowNode($runId, $key)) {
            return;
        }
        $config = is_array($node['config'] ?? null) ? $node['config'] : [];
        $userId = (int)($config['assignee_user_id'] ?? $config['user_id'] ?? 0);
        $user = $userId > 0 ? $this->db->user($userId) : null;
        if (!$user) {
            throw new RuntimeException('Choose a person for the human review step.');
        }
        $title = trim((string)($node['title'] ?? 'Review'));
        if ($title === '') {
            $title = 'Review';
        }
        $instruction = trim((string)($config['instruction'] ?? ''));
        if ($instruction === '') {
            $instruction = $title;
        }
        $task = $this->db->insertTask([
            'project_id' => (int)$project['id'],
            'title' => $title,
            'description' => '',
            'status' => 'in_progress',
            'assigned_agent' => 'human',
            'schedule_time' => null,
            'workflow_run_id' => $runId,
            'workflow_node_key' => $key,
            'assignee_user_id' => $userId,
        ]);
        $this->db->updateTask((int)$task['id'], ['held' => 1, 'schedule_time' => null, 'status' => 'in_progress']);
        $this->db->insertSubtask((int)$task['id'], $title, 'in_progress', 'human', $instruction);
    }

    public function slotTaken(): bool
    {
        if ($this->db->workflowRunning()) {
            return true;
        }
        return $this->processLive();
    }

    public function processLive(): bool
    {
        $pid = (int)$this->db->getSetting('workflow_run_pid', '0');
        if ($pid <= 1) {
            return false;
        }
        $result = Process::run(['ps', '-ww', '-p', (string)$pid, '-o', 'command='], null, null, 3);
        if ((int)$result['code'] !== 0) {
            return false;
        }
        return str_contains((string)$result['stdout'], 'run-workflow.php');
    }

    private function walk(array $workflow, int $runId, array $project, int $jobId): void
    {
        $nodes = [];
        foreach ($workflow['nodes'] as $node) {
            $nodes[$node['node_key']] = $node;
        }
        $edges = $workflow['edges'];
        $state = [];
        $existing = $this->db->workflowRun($runId);
        foreach ($existing['nodes'] ?? [] as $row) {
            $state[$row['node_key']] = $row;
        }
        $guard = 0;
        while ($guard < 80) {
            $guard++;
            if ($this->db->runStopRequested((int)$project['id'])) {
                $this->db->updateWorkflowRun($runId, ['status' => 'stopped', 'finished_at' => date('Y-m-d H:i:s')]);
                return;
            }
            $this->skipDead($nodes, $edges, $state, $runId);
            $ready = $this->ready($nodes, $edges, $state);
            if ($ready === []) {
                return;
            }
            foreach ($ready as $key) {
                $node = $nodes[$key];
                $this->db->touchJob($jobId);
                if (($node['type'] ?? '') === 'human') {
                    $this->openReviewTask($workflow, $node, $runId, $project);
                    $this->db->saveWorkflowRunNode($runId, $key, 'waiting', 'Waiting for review.', '');
                    $this->db->updateWorkflowRun($runId, ['status' => 'waiting', 'result' => 'Waiting for review.']);
                    return;
                }
                $result = $this->execute($node, $state, $project);
                $ok = !str_starts_with(strtolower($result['text']), 'error');
                $chosen = $this->choose($node, $edges, $result['text'], $ok);
                $this->db->saveWorkflowRunNode($runId, $key, $ok ? 'done' : 'failed', $result['text'], $chosen);
                $state[$key] = ['node_key' => $key, 'status' => $ok ? 'done' : 'failed', 'result' => $result['text'], 'chosen_edge' => $chosen];
                $this->db->updateWorkflowRun($runId, ['result' => $result['text']]);
                if (!$ok && ($node['type'] ?? '') !== 'condition') {
                    throw new RuntimeException($result['text']);
                }
            }
        }
    }

    private function skipDead(array $nodes, array $edges, array &$state, int $runId): void
    {
        $changed = true;
        while ($changed) {
            $changed = false;
            foreach ($nodes as $key => $node) {
                if (isset($state[$key])) {
                    continue;
                }
                $incoming = [];
                foreach ($edges as $edge) {
                    if ($edge['to_key'] === $key) {
                        $incoming[] = $edge;
                    }
                }
                if ($incoming === []) {
                    continue;
                }
                $settled = true;
                $open = false;
                foreach ($incoming as $edge) {
                    $from = $state[$edge['from_key']] ?? null;
                    if (!$from || !in_array($from['status'], ['done', 'failed', 'skipped'], true)) {
                        $settled = false;
                        break;
                    }
                    if ($this->edgeOpen($edge, $from)) {
                        $open = true;
                    }
                }
                if ($settled && !$open) {
                    $this->db->saveWorkflowRunNode($runId, $key, 'skipped', '', '');
                    $state[$key] = ['node_key' => $key, 'status' => 'skipped', 'result' => '', 'chosen_edge' => ''];
                    $changed = true;
                }
            }
        }
    }

    private function edgeOpen(array $edge, array $from): bool
    {
        if (($from['status'] ?? '') !== 'done') {
            return false;
        }
        $need = trim((string)$edge['condition']);
        $chosen = trim((string)($from['chosen_edge'] ?? ''));
        return $need === '' || $need === $chosen || $chosen === '';
    }

    private function ready(array $nodes, array $edges, array $state): array
    {
        $ready = [];
        foreach ($nodes as $key => $node) {
            if (isset($state[$key]) && in_array($state[$key]['status'], ['done', 'failed', 'waiting', 'skipped'], true)) {
                continue;
            }
            $incoming = [];
            foreach ($edges as $edge) {
                if ($edge['to_key'] === $key) {
                    $incoming[] = $edge;
                }
            }
            if ($incoming === []) {
                if (($node['type'] ?? '') === 'trigger') {
                    $ready[] = $key;
                }
                continue;
            }
            if (($node['type'] ?? '') === 'merge') {
                $all = true;
                foreach ($incoming as $edge) {
                    $from = $state[$edge['from_key']] ?? null;
                    if (!$from || !in_array($from['status'], ['done', 'failed', 'skipped'], true)) {
                        $all = false;
                        break;
                    }
                }
                if ($all) {
                    $ready[] = $key;
                }
                continue;
            }
            foreach ($incoming as $edge) {
                $from = $state[$edge['from_key']] ?? null;
                if (!$from || ($from['status'] ?? '') !== 'done') {
                    continue;
                }
                $need = trim((string)$edge['condition']);
                $chosen = trim((string)($from['chosen_edge'] ?? ''));
                if ($need === '' || $need === $chosen || $chosen === '') {
                    $ready[] = $key;
                    break;
                }
            }
        }
        return $ready;
    }

    private function execute(array $node, array $state, array $project): array
    {
        $type = (string)($node['type'] ?? '');
        $config = is_array($node['config'] ?? null) ? $node['config'] : [];
        $prior = $this->priorText($state);
        if ($type === 'trigger' || $type === 'end') {
            return ['text' => $type === 'end' ? 'Done.' : 'Started.'];
        }
        if ($type === 'merge') {
            return ['text' => $prior !== '' ? $prior : 'Merged.'];
        }
        if ($type === 'condition') {
            $ok = $this->matches($config, $prior);
            return ['text' => $ok ? 'yes' : 'no'];
        }
        $folder = (string)($project['folder_name'] ?? '');
        $projectId = (int)$project['id'];
        if ($type === 'skill') {
            $name = trim((string)($config['skill'] ?? $config['name'] ?? ''));
            $args = is_array($config['args'] ?? null) ? $config['args'] : [];
            if ($name === '') {
                return ['text' => 'Error: Skill name is missing.'];
            }
            $result = app_services()['skills']->run($name, $args, $folder, true);
            $text = trim((string)($result['stdout'] ?? ''));
            if ((int)($result['exit_code'] ?? 1) !== 0) {
                $text = 'Error: ' . trim((string)($result['stderr'] ?? $text));
            }
            return ['text' => $text !== '' ? $text : 'Skill finished.'];
        }
        if ($type === 'mcp') {
            $args = [
                'action' => (string)($config['action'] ?? 'call'),
                'server' => (string)($config['server'] ?? ''),
                'tool' => (string)($config['tool'] ?? ''),
                'arguments' => $config['arguments'] ?? [],
            ];
            return ['text' => (new CapabilityTools($this->db))->mcp($args)];
        }
        if ($type === 'agent') {
            $agent = strtolower(trim((string)($config['agent'] ?? 'researcher')));
            $instruction = trim((string)($config['instruction'] ?? $node['title'] ?? ''));
            if ($prior !== '') {
                $instruction .= "\n\nPrevious result:\n" . $prior;
            }
            $emit = static function (): void {
            };
            $runner = app_services()['subagents'];
            if ($agent === 'consultant') {
                $text = $runner->consult($folder, $instruction, $emit, $projectId, null, true);
            } else {
                $text = $runner->run($agent, $folder, $instruction, $emit, $projectId, null, true);
            }
            return ['text' => trim($text) !== '' ? trim($text) : 'Agent finished.'];
        }
        return ['text' => 'Error: Unknown node type.'];
    }

    private function matches(array $config, string $prior): bool
    {
        $op = strtolower(trim((string)($config['op'] ?? 'not_empty')));
        $value = (string)($config['value'] ?? '');
        $text = strtolower($prior);
        if ($op === 'contains') {
            return $value !== '' && str_contains($text, strtolower($value));
        }
        if ($op === 'success') {
            return $prior !== '' && !str_starts_with($text, 'error');
        }
        if ($op === 'failed') {
            return str_starts_with($text, 'error');
        }
        if ($op === 'empty') {
            return trim($prior) === '';
        }
        return trim($prior) !== '';
    }

    private function choose(array $node, array $edges, string $result, bool $ok): string
    {
        if (($node['type'] ?? '') === 'condition') {
            return strtolower(trim($result)) === 'yes' ? 'yes' : 'no';
        }
        return $ok ? '' : 'failed';
    }

    private function priorText(array $state): string
    {
        $bits = [];
        foreach ($state as $row) {
            $text = trim((string)($row['result'] ?? ''));
            if ($text !== '') {
                $bits[] = $text;
            }
        }
        return implode("\n", $bits);
    }

    private function advanceSchedule(array $workflow): void
    {
        if (($workflow['trigger_kind'] ?? '') !== 'schedule') {
            return;
        }
        $interval = (string)($workflow['trigger_interval'] ?? 'none');
        $from = (string)($workflow['next_run'] ?? $workflow['schedule_time'] ?? date('Y-m-d H:i:s'));
        $next = Workflow::nextRun($interval, $from);
        if ($next) {
            $this->db->updateWorkflow((int)$workflow['id'], ['next_run' => $next, 'schedule_time' => $next]);
        }
    }
}
