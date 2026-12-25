<?php

class Workflow
{
    public const TYPES = ['trigger', 'agent', 'skill', 'mcp', 'condition', 'merge', 'human', 'end'];
    public const INTERVALS = ['none', '5min', '15min', '30min', 'hourly', 'daily', 'weekly', 'monthly'];

    public function __construct(private Database $db)
    {
    }

    public function create(int $projectId, array $args): array
    {
        $title = $this->oneLine((string)($args['title'] ?? ''));
        if ($title === '') {
            throw new InvalidArgumentException('Workflow title is required.');
        }
        $description = trim((string)($args['description'] ?? ''));
        $trigger = $this->trigger($args);
        $saved = $this->db->insertWorkflow([
            'project_id' => $projectId,
            'title' => $title,
            'description' => $description,
            'active' => array_key_exists('active', $args) ? ((int)$args['active'] === 1 ? 1 : 0) : 1,
            'trigger_kind' => $trigger['kind'],
            'trigger_interval' => $trigger['interval'],
            'schedule_time' => $trigger['schedule_time'],
            'next_run' => $trigger['next_run'],
        ]);
        $nodes = $this->nodes($args['nodes'] ?? null, $title, $trigger);
        $edges = $this->edges($args['edges'] ?? [], $nodes);
        $this->db->saveWorkflowGraph((int)$saved['id'], $nodes, $edges);
        return $this->db->workflow((int)$saved['id']);
    }

    public function update(int $id, array $args): array
    {
        $existing = $this->db->workflow($id);
        if (!$existing) {
            throw new RuntimeException('Workflow not found.');
        }
        $fields = [];
        if (array_key_exists('title', $args)) {
            $title = $this->oneLine((string)$args['title']);
            if ($title === '') {
                throw new InvalidArgumentException('Workflow title is required.');
            }
            $fields['title'] = $title;
        }
        if (array_key_exists('description', $args)) {
            $fields['description'] = trim((string)$args['description']);
        }
        if (array_key_exists('active', $args)) {
            $fields['active'] = (int)$args['active'] === 1 ? 1 : 0;
        }
        if ($this->hasTrigger($args)) {
            $trigger = $this->trigger($args, $existing);
            $fields['trigger_kind'] = $trigger['kind'];
            $fields['trigger_interval'] = $trigger['interval'];
            $fields['schedule_time'] = $trigger['schedule_time'];
            $fields['next_run'] = $trigger['next_run'];
        }
        if ($fields) {
            $this->db->updateWorkflow($id, $fields);
        }
        if (array_key_exists('nodes', $args) || array_key_exists('edges', $args)) {
            $fresh = $this->db->workflow($id);
            $trigger = [
                'kind' => (string)($fresh['trigger_kind'] ?? 'manual'),
                'interval' => (string)($fresh['trigger_interval'] ?? 'none'),
                'schedule_time' => $fresh['schedule_time'] ?? null,
            ];
            $nodes = $this->nodes($args['nodes'] ?? $fresh['nodes'], (string)$fresh['title'], $trigger);
            $edges = $this->edges($args['edges'] ?? $fresh['edges'], $nodes);
            $this->db->saveWorkflowGraph($id, $nodes, $edges);
            $fromNode = $this->triggerFromNodes($nodes);
            if ($fromNode) {
                $this->db->updateWorkflow($id, $fromNode);
            }
        }
        return $this->db->workflow($id);
    }

    public function handle(int $projectId, array $args): string
    {
        $action = strtolower(trim((string)($args['action'] ?? 'list')));
        try {
            if ($projectId <= 0) {
                return $action === 'list' ? 'Open a project to see its workflows.' : 'Workflows belong to a project. Create or open a project first.';
            }
            if ($action === 'list') {
                return $this->listing($projectId);
            }
            if ($action === 'create') {
                $workflow = $this->create($projectId, $args);
                return 'Created workflow #' . $workflow['id'] . ': ' . $workflow['title'] . "\n" . $this->detail($workflow);
            }
            $id = (int)($args['id'] ?? $args['workflow_id'] ?? 0);
            $existing = $id > 0 ? $this->db->workflow($id) : null;
            if (!$existing || (int)$existing['project_id'] !== $projectId) {
                return 'Workflow not found.';
            }
            if ($action === 'update') {
                $workflow = $this->update($id, $args);
                return 'Updated workflow #' . $workflow['id'] . ': ' . $workflow['title'] . "\n" . $this->detail($workflow);
            }
            if ($action === 'pause') {
                $workflow = $this->update($id, ['active' => 0]);
                return 'Paused workflow #' . $workflow['id'] . ': ' . $workflow['title'];
            }
            if ($action === 'resume' || $action === 'activate') {
                $workflow = $this->update($id, ['active' => 1]);
                return 'Resumed workflow #' . $workflow['id'] . ': ' . $workflow['title'];
            }
            if ($action === 'delete') {
                $this->db->deleteWorkflow($id);
                return 'Deleted workflow #' . $id . ': ' . $existing['title'];
            }
            if ($action === 'run') {
                $runner = new WorkflowRunner($this->db);
                if ($runner->slotTaken()) {
                    return 'A workflow is already running.';
                }
                $runner->launch($existing);
                return 'Started workflow #' . $id . ': ' . $existing['title'];
            }
        } catch (InvalidArgumentException $e) {
            return $e->getMessage();
        } catch (RuntimeException $e) {
            return $e->getMessage();
        }
        return 'Unknown workflow action. Use list, create, update, pause, resume, delete, or run.';
    }

    public function listing(?int $projectId): string
    {
        if ($projectId !== null && $projectId <= 0) {
            return 'Open a project to see its workflows.';
        }
        $lines = [];
        foreach ($this->db->workflows($projectId) as $row) {
            $full = $this->db->workflow((int)$row['id']);
            if (!$full) {
                continue;
            }
            $state = (int)$full['active'] === 1 ? 'active' : 'paused';
            $line = '#' . $full['id'] . ' [' . $state . '] ' . $full['title'];
            if (($full['trigger_kind'] ?? '') === 'schedule') {
                $line .= ' · ' . ($full['trigger_interval'] ?? 'none');
                if (!empty($full['next_run'])) {
                    $line .= ' next ' . $full['next_run'];
                }
            } else {
                $line .= ' · manual';
            }
            $desc = trim((string)($full['description'] ?? ''));
            if ($desc !== '') {
                $line .= ' — ' . trim(clip_text(preg_replace('/\s+/', ' ', $desc) ?? $desc, 180));
            }
            $lines[] = $line;
            foreach ($full['nodes'] as $node) {
                $lines[] = '  - ' . $node['node_key'] . ' [' . $node['type'] . '] ' . $node['title'];
            }
            foreach ($full['edges'] as $edge) {
                $cond = $edge['condition'] !== '' ? ' if ' . $edge['condition'] : '';
                $lines[] = '  - ' . $edge['from_key'] . ' -> ' . $edge['to_key'] . $cond;
            }
        }
        return $lines ? implode("\n", $lines) : 'No workflows yet.';
    }

    public function detail(array $workflow): string
    {
        $lines = ['#' . $workflow['id'] . ' ' . $workflow['title']];
        $desc = trim((string)($workflow['description'] ?? ''));
        if ($desc !== '') {
            $lines[] = $desc;
        }
        $lines[] = ((int)($workflow['active'] ?? 0) === 1 ? 'active' : 'paused') . ' · ' . (($workflow['trigger_kind'] ?? '') === 'schedule' ? ($workflow['trigger_interval'] ?? 'none') : 'manual');
        foreach ($workflow['nodes'] ?? [] as $node) {
            $lines[] = '- ' . $node['node_key'] . ' [' . $node['type'] . '] ' . $node['title'];
        }
        foreach ($workflow['edges'] ?? [] as $edge) {
            $cond = $edge['condition'] !== '' ? ' if ' . $edge['condition'] : '';
            $lines[] = '- ' . $edge['from_key'] . ' -> ' . $edge['to_key'] . $cond;
        }
        return implode("\n", $lines);
    }

    public static function nextRun(string $interval, string $from): ?string
    {
        $seconds = [
            '5min' => 300,
            '15min' => 900,
            '30min' => 1800,
            'hourly' => 3600,
            'daily' => 86400,
            'weekly' => 604800,
        ];
        $base = strtotime($from) ?: time();
        $now = time();
        if (isset($seconds[$interval])) {
            $step = $seconds[$interval];
            if ($base <= $now) {
                $base += (int)ceil(($now - $base + 1) / $step) * $step;
            } else {
                $base += $step;
            }
            return date('Y-m-d H:i:s', $base);
        }
        if ($interval !== 'monthly') {
            return null;
        }
        $guard = 0;
        do {
            $next = strtotime('+1 month', $base);
            if ($next === false || $next <= $base) {
                return null;
            }
            $base = $next;
            $guard++;
        } while ($base <= $now && $guard < 240);
        return date('Y-m-d H:i:s', $base);
    }

    private function trigger(array $args, ?array $existing = null): array
    {
        $kind = strtolower(trim((string)($args['trigger_kind'] ?? $args['trigger'] ?? ($existing['trigger_kind'] ?? 'manual'))));
        if (!in_array($kind, ['manual', 'schedule'], true)) {
            $kind = 'manual';
        }
        $interval = strtolower(trim((string)($args['trigger_interval'] ?? $args['interval'] ?? ($existing['trigger_interval'] ?? 'none'))));
        if (!in_array($interval, self::INTERVALS, true)) {
            $interval = 'none';
        }
        $schedule = $args['schedule_time'] ?? ($existing['schedule_time'] ?? null);
        $schedule = is_string($schedule) ? trim($schedule) : '';
        if ($kind === 'manual' || $interval === 'none') {
            return ['kind' => 'manual', 'interval' => 'none', 'schedule_time' => null, 'next_run' => null];
        }
        if ($schedule === '') {
            $schedule = date('Y-m-d H:i:s');
        } else {
            $at = strtotime($schedule);
            $schedule = $at === false ? date('Y-m-d H:i:s') : date('Y-m-d H:i:s', $at);
        }
        $next = $schedule;
        if (strtotime($schedule) !== false && strtotime($schedule) <= time()) {
            $next = self::nextRun($interval, $schedule) ?? $schedule;
        }
        return ['kind' => 'schedule', 'interval' => $interval, 'schedule_time' => $schedule, 'next_run' => $next];
    }

    private function hasTrigger(array $args): bool
    {
        foreach (['trigger_kind', 'trigger', 'trigger_interval', 'interval', 'schedule_time'] as $key) {
            if (array_key_exists($key, $args)) {
                return true;
            }
        }
        return false;
    }

    private function nodes(mixed $raw, string $title, array $trigger): array
    {
        if (is_string($raw)) {
            $decoded = json_decode($raw, true);
            $raw = is_array($decoded) ? $decoded : [];
        }
        if (!is_array($raw) || $raw === []) {
            return [[
                'node_key' => 'trigger',
                'type' => 'trigger',
                'title' => $trigger['kind'] === 'schedule' ? 'Schedule' : 'Manual start',
                'config' => $trigger,
                'pos_x' => 80,
                'pos_y' => 160,
            ]];
        }
        $nodes = [];
        $seen = [];
        $x = 80;
        foreach ($raw as $item) {
            if (!is_array($item)) {
                continue;
            }
            $key = strtolower(trim((string)($item['node_key'] ?? $item['key'] ?? $item['id'] ?? '')));
            $key = preg_replace('/[^a-z0-9_-]/', '', $key) ?? '';
            if ($key === '' || isset($seen[$key])) {
                $key = 'n' . (count($nodes) + 1);
            }
            $type = strtolower(trim((string)($item['type'] ?? 'agent')));
            if (!in_array($type, self::TYPES, true)) {
                throw new InvalidArgumentException('Unknown workflow node type: ' . $type);
            }
            $nodeTitle = $this->oneLine((string)($item['title'] ?? $type));
            $config = $item['config'] ?? [];
            if (is_string($config)) {
                $decoded = json_decode($config, true);
                $config = is_array($decoded) ? $decoded : [];
            }
            if (!is_array($config)) {
                $config = [];
            }
            $nodes[] = [
                'node_key' => $key,
                'type' => $type,
                'title' => $nodeTitle !== '' ? $nodeTitle : $type,
                'config' => $config,
                'pos_x' => isset($item['pos_x']) ? (float)$item['pos_x'] : $x,
                'pos_y' => isset($item['pos_y']) ? (float)$item['pos_y'] : 160,
            ];
            $seen[$key] = true;
            $x += 220;
        }
        $hasTrigger = false;
        foreach ($nodes as $node) {
            if ($node['type'] === 'trigger') {
                $hasTrigger = true;
                break;
            }
        }
        if (!$hasTrigger) {
            array_unshift($nodes, [
                'node_key' => 'trigger',
                'type' => 'trigger',
                'title' => $title,
                'config' => $trigger,
                'pos_x' => 80,
                'pos_y' => 160,
            ]);
        }
        return $nodes;
    }

    private function edges(mixed $raw, array $nodes): array
    {
        if (is_string($raw)) {
            $decoded = json_decode($raw, true);
            $raw = is_array($decoded) ? $decoded : [];
        }
        if (!is_array($raw)) {
            $raw = [];
        }
        $keys = [];
        foreach ($nodes as $node) {
            $keys[$node['node_key']] = true;
        }
        $edges = [];
        foreach ($raw as $item) {
            if (!is_array($item)) {
                continue;
            }
            $from = strtolower(trim((string)($item['from_key'] ?? $item['from'] ?? '')));
            $to = strtolower(trim((string)($item['to_key'] ?? $item['to'] ?? '')));
            if ($from === '' || $to === '' || !isset($keys[$from]) || !isset($keys[$to])) {
                continue;
            }
            $edges[] = [
                'from_key' => $from,
                'to_key' => $to,
                'condition' => trim((string)($item['condition'] ?? '')),
            ];
        }
        if ($edges === [] && count($nodes) > 1) {
            for ($i = 0; $i < count($nodes) - 1; $i++) {
                $edges[] = [
                    'from_key' => $nodes[$i]['node_key'],
                    'to_key' => $nodes[$i + 1]['node_key'],
                    'condition' => '',
                ];
            }
        }
        return $edges;
    }

    private function triggerFromNodes(array $nodes): ?array
    {
        foreach ($nodes as $node) {
            if ($node['type'] !== 'trigger') {
                continue;
            }
            $config = is_array($node['config'] ?? null) ? $node['config'] : [];
            return $this->trigger($config);
        }
        return null;
    }

    private function oneLine(string $value): string
    {
        $value = trim(preg_replace('/\s+/u', ' ', $value) ?? $value);
        if (mb_strlen($value) <= 125) {
            return $value;
        }
        return rtrim(mb_substr($value, 0, 122)) . '...';
    }
}
