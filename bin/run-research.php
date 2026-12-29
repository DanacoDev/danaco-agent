<?php

require __DIR__ . '/../src/bootstrap.php';

if (PHP_SAPI !== 'cli') {
    fwrite(STDERR, "Run this from the command line.\n");
    exit(1);
}

$jobId = (int)($argv[1] ?? 0);
if ($jobId <= 0) {
    fwrite(STDERR, "Missing job id.\n");
    exit(1);
}

$db = Database::instance();
$job = $db->job($jobId);
if (!$job || (string)($job['kind'] ?? '') !== 'research') {
    exit(0);
}
$projectId = (int)($job['project_id'] ?? 0);
$payload = json_decode((string)($job['payload'] ?? ''), true);
$slug = is_array($payload) ? trim((string)($payload['slug'] ?? '')) : '';
$folder = is_array($payload) ? trim((string)($payload['folder'] ?? '')) : '';
if ($projectId <= 0 || $slug === '' || $folder === '') {
    $db->finishJob($jobId);
    exit(0);
}

$passes = 0;
$hold = '';
try {
    while (true) {
        if (!$db->jobIsRunning($jobId)) {
            exit(0);
        }
        $db->touchJob($jobId);
        if (!research_mission_active($folder, $slug)) {
            $db->loopWrite($jobId, $projectId, 'researcher', 'process', 'Research ' . $slug . ' turned off');
            if ($db->jobIsRunning($jobId)) {
                $db->finishJob($jobId);
            }
            exit(0);
        }
        $why = '';
        if ($db->foregroundWork()) {
            $why = 'paused while chat or a task is using the model';
        } else {
            $board = research_pass_board($folder, $slug);
            if ($board === null) {
                $why = 'board unavailable';
            } elseif (!empty($board['idle'])) {
                $why = 'idle';
            }
        }
        if ($why !== '') {
            if ($hold !== $why) {
                $db->loopWrite($jobId, $projectId, 'researcher', 'process', 'Research ' . $slug . ' · ' . $why);
                $hold = $why;
            }
            sleep(20);
            continue;
        }
        $hold = '';
        try {
            $result = app_services()['subagents']->run('researcher', $folder, research_pass_instruction($slug, true), static function (): void {
            }, $projectId, function () use ($db, $jobId): bool {
                $db->touchJob($jobId);
                return !$db->jobIsRunning($jobId);
            }, true);
        } catch (ChatStopped $e) {
            if (!$db->jobIsRunning($jobId)) {
                exit(0);
            }
            sleep(15);
            continue;
        } catch (Throwable $e) {
            if (!$db->jobIsRunning($jobId)) {
                exit(0);
            }
            $db->loopWrite($jobId, $projectId, 'researcher', 'process', 'Research ' . $slug . ' · ' . $e->getMessage());
            sleep(str_contains($e->getMessage(), 'Only one subagent') ? 15 : 30);
            continue;
        }
        if (!$db->jobIsRunning($jobId)) {
            exit(0);
        }
        $passes++;
        $line = trim(preg_replace('/\s+/', ' ', $result) ?? '');
        if (strlen($line) > 180) {
            $line = substr($line, 0, 177) . '...';
        }
        $db->loopWrite($jobId, $projectId, 'researcher', 'process', 'Research ' . $slug . ' · ' . ($line !== '' ? $line : 'pass ' . $passes));
    }
} catch (Throwable $e) {
    $db->loopWrite($jobId, $projectId, 'researcher', 'process', 'Research stopped · ' . $e->getMessage());
    fwrite(STDERR, $e->getMessage() . "\n");
    exit(1);
}

function research_mission_active(string $folder, string $slug): bool
{
    $path = Projects::root($folder) . '/database/research-' . $slug . '.db';
    if (!is_file($path)) {
        return false;
    }
    try {
        $pdo = new PDO('sqlite:' . $path, null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
        $pdo->exec('PRAGMA busy_timeout = 5000');
        $pdo->query('PRAGMA journal_mode = WAL')->fetch();
        $have = [];
        foreach ($pdo->query('PRAGMA table_info(meta)') as $col) {
            $have[] = (string)$col['name'];
        }
        if (!in_array('active', $have, true)) {
            return false;
        }
        return (int)$pdo->query('SELECT active FROM meta WHERE id = 1')->fetchColumn() === 1;
    } catch (Throwable $e) {
        return false;
    }
}

function research_pass_board(string $folder, string $slug): ?array
{
    $result = app_services()['skills']->run('research_loop', ['action' => 'board', 'name' => $slug], $folder, false, false);
    $payload = json_decode((string)($result['stdout'] ?? ''), true);
    if (!is_array($payload) || (int)($result['exit_code'] ?? 1) !== 0) {
        return null;
    }
    return $payload;
}

function research_pass_instruction(string $slug, bool $auto = false): string
{
    $gate = "3. This mission runs automatically. Do not stop for a proposed idea. New ideas go straight to testing. Call action next.\n";
    $conclude = " If the stage is conclude, no branch is still testing. Commit kind reflect on an existing idea. Pass its id and insight. Omit statement to keep its wording. Do not change any other idea. Do not add a new hypothesis. If the stage is options, the brief can be answered. Commit kind options with suggested solutions or designs under the current goal and requirements. Write them in plain language. They stay drafts. Do not add a hypothesis. If the stage is improve, the designs are still drafts. Add falsification queries for what is still uncertain, or a child idea if a design gap needs checking. If the packet lists suggestions, use one when it fits.";
    return "Slug: {$slug}\n"
        . "This is one research pass on this slug. A new mission is created by the user or the main agent. Do not call action mission, brief, auto, review, options, or suggest. Do not create a task. Do not call tasklist. Do not write a wiki file. Do not open the database with sqlite_helper.\n"
        . "Call research_loop with name {$slug}. One call to next, then one commit, then stop. Do not list the project. Do not read wiki files, including PROJECT.md and plan.md. Do not call action status. The packet already has the goal and requirements.\n"
        . "1. Call action next. Judge against the current goal and requirements.\n"
        . "2. If there are no hypotheses, call action commit, kind reflect. The call is {\"action\":\"commit\",\"name\":\"{$slug}\",\"kind\":\"reflect\",\"hypotheses\":[{\"statement\":\"one to four words\",\"status\":\"proposed\",\"parent_id\":0}]}. The list argument is hypotheses. It holds at most three roots. A root is a short title of that direction, not a sentence. Then stop.\n"
        . $gate
        . "4. Otherwise call action next once. If the stage is idle, stop. If the packet says the hypotheses are approved, add falsification queries for the testing hypotheses and do not add a hypothesis in that pass. If the stage is reflect, call commit once. Do not call next again. Do not call add. Do not call idea. Judge the existing ideas against the goal and requirements. Settle a hypothesis that the evidence already supports, narrows, or refutes. Park a dead end. Add falsification queries for ideas that still need checking. If you only add queries, pass hypotheses as an empty list. Add a child only when the existing ideas are not sufficient. If you add a child, also add falsification queries. A query-only reflect is {\"action\":\"commit\",\"name\":\"{$slug}\",\"kind\":\"reflect\",\"hypotheses\":[],\"queries\":[\"one plain search\"]}. Read constraints.lessons and priors first. At most three children. A child is one full sentence, not a short title. The one-to-four-word title is only for the first roots. A child refines, corrects, or extends its parent. A new child hangs from a testing hypothesis. A settled hypothesis gets a child only when it has a direction. Each new item includes parent_id. An idea that already has children keeps its wording. Do not change it. Do not restate a lesson, a finding, the parent, or a sibling. To revisit a lesson, put counter #<id> in falsification. A hypothesis you set to supported, narrowed, or refuted includes insight, one or two sentences. Set confidence to high when that conclusion is an answer. Use moderate when it holds but is not yet an answer. A supported or narrowed node settles only that node. Every other testing branch stays testing. A parked or refuted node closes the open cards under it. A finding under it stays, and it gets no children.{$conclude} If the packet is a falsification query, search it with arxiv first, then web_search. If arxiv returns HTTP 429 or cannot be reached, call arxiv once more with the same query before web_search. If web_search is empty, try one shorter query, then fetch a known page with fetch_url. A paper weighs a little more than a web page when both bear on the claim. Read a useful paper with arxiv action read. Otherwise judge that one packet and call action commit. A delta is {\"action\":\"commit\",\"name\":\"{$slug}\",\"kind\":\"delta\",\"chunk_id\":25,\"items\":[{\"kind\":\"reinforces\",\"claim_id\":10}]}. kind sits next to action. A delta passes chunk_id once and items. When claims is empty, the item is {\"kind\":\"novel\",\"text\":\"one sentence\"}. reinforces is {\"kind\":\"reinforces\",\"claim_id\":1}. claim_id is one number from claims. Do not pass claim_ids. If that commit is rejected, send the corrected commit. Stop after the commit succeeds. Do not take another packet. Do not turn the mission off.";
}
