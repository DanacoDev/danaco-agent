<?php

$args = json_decode(stream_get_contents(STDIN) ?: '', true);
if (!is_array($args)) {
    $args = [];
}

const RESEARCH_SCHEMA = 7;

const RESEARCH_TABLES = [
    'meta' => ['id', 'schema_version', 'title', 'question', 'scope', 'cycle', 'last_reflect_cycle', 'last_lint_cycle', 'ingest_since_reflect', 'active', 'auto', 'options', 'options_state', 'options_note', 'options_cycle', 'suggestions'],
    'sources' => ['id', 'title', 'year', 'authors', 'path', 'url', 'kind', 'status', 'skip_reason', 'dedupe'],
    'chunks' => ['id', 'source_id', 'section', 'text', 'position'],
    'topics' => ['id', 'title', 'title_key', 'synthesis', 'status', 'updated_cycle'],
    'claims' => ['id', 'text', 'norm', 'status', 'topic_id', 'chunk_ids', 'superseded_by', 'cycle'],
    'hypotheses' => ['id', 'statement', 'status', 'confidence', 'claim_ids', 'falsification', 'needs_review', 'parent_id', 'insight', 'direction', 'inherited'],
    'contradictions' => ['id', 'summary', 'claim_ids', 'chunk_ids', 'settle_note', 'status', 'topic_id'],
    'deltas' => ['id', 'chunk_id', 'kind', 'claim_ids', 'cycle', 'note'],
    'queue' => ['id', 'kind', 'priority', 'payload', 'status', 'leased_at', 'ref'],
];

foreach (['sql', 'table', 'columns', 'database', 'filename'] as $banned) {
    if (array_key_exists($banned, $args)) {
        research_out(['message' => 'research_loop does not take SQL, a table, a column list, or a filename. Pass action and name.'], 1);
    }
}

$args = research_normalize_call($args);
$action = strtolower(trim((string)($args['action'] ?? '')));
if (!in_array($action, ['mission', 'add', 'next', 'commit', 'review', 'idea', 'status', 'board', 'active', 'auto', 'read', 'brief', 'options', 'suggest'], true)) {
    research_out(['message' => 'action is mission, add, next, commit, review, idea, status, board, active, auto, read, brief, options, or suggest.'], 1);
}

if ($action === 'mission') {
    research_mission($args);
}
if ($action === 'status' && trim((string)($args['name'] ?? '')) === '') {
    $slugs = research_slugs();
    if (count($slugs) !== 1) {
        research_out(research_slug_list($slugs), count($slugs) === 0 ? 1 : 0);
    }
    $args['name'] = $slugs[0];
}

$slug = research_slug_arg($args);
$path = research_db_path($slug);
if (!is_file($path)) {
    research_out(['message' => 'No mission named ' . $slug . '. Call mission first. Do not create the database yourself.'], 1);
}
$db = research_connect($path);
research_migrate($db);
research_assert_schema($db);

if ($action === 'add') {
    research_add($db, $slug, $args);
}
if ($action === 'next') {
    research_next($db, $slug);
}
if ($action === 'commit') {
    research_commit($db, $slug, $args);
}
if ($action === 'review') {
    research_review($db, $slug, $args);
}
if ($action === 'idea') {
    research_idea($db, $slug, $args);
}
if ($action === 'board') {
    research_quiesce_parked($db);
    research_out(research_board($db, $slug));
}
if ($action === 'read') {
    research_read($db, $slug, $args);
}
if ($action === 'active') {
    research_active($db, $slug, $args);
}
if ($action === 'auto') {
    research_auto($db, $slug, $args);
}
if ($action === 'brief') {
    research_brief($db, $slug, $args);
}
if ($action === 'options') {
    research_options($db, $slug, $args);
}
if ($action === 'suggest') {
    research_suggest($db, $slug, $args);
}
research_quiesce_parked($db);
$view = research_status_view($db);
unset($view['lines'], $view['open_contradictions']);
research_out(['name' => $slug, 'message' => research_status_text($db, $slug), 'view' => $view]);

function research_options_state(PDO $db): string
{
    $meta = research_meta($db);
    return strtolower(trim((string)($meta['options_state'] ?? '')));
}

function research_options_list(PDO $db): array
{
    $meta = research_meta($db);
    $decoded = json_decode((string)($meta['options'] ?? ''), true);
    return is_array($decoded) ? $decoded : [];
}

function research_live_options(PDO $db): array
{
    $lessons = $db->query("SELECT statement FROM hypotheses WHERE status IN ('refuted', 'parked')")->fetchAll(PDO::FETCH_ASSOC);
    $out = [];
    foreach (research_options_list($db) as $option) {
        if (!is_array($option) || research_option_ruled_out($option, $lessons)) {
            continue;
        }
        $out[] = $option;
    }
    return $out;
}

function research_option_ruled_out(array $option, array $lessons): bool
{
    $weak = ['energy', 'effect', 'method', 'design', 'small', 'scale', 'compact', 'using', 'based', 'could', 'might', 'would', 'their', 'which', 'where', 'there', 'these', 'those', 'about', 'after', 'before', 'under', 'while', 'point', 'provide', 'fusion', 'novel', 'prototype'];
    $titleWords = research_words((string)($option['title'] ?? ''));
    foreach ($lessons as $lesson) {
        $lessonWords = research_words((string)($lesson['statement'] ?? ''));
        foreach (array_intersect($titleWords, $lessonWords) as $word) {
            if (strlen($word) >= 6 && !in_array($word, $weak, true)) {
                return true;
            }
        }
    }
    return false;
}

function research_clear_options(PDO $db): void
{
    $db->prepare("UPDATE meta SET options = '', options_state = '', options_note = '', options_cycle = 0 WHERE id = 1")->execute();
}

function research_suggestions_list(PDO $db): array
{
    $meta = research_meta($db);
    $decoded = json_decode((string)($meta['suggestions'] ?? ''), true);
    if (!is_array($decoded)) {
        return [];
    }
    $out = [];
    foreach ($decoded as $item) {
        $text = trim(is_array($item) ? (string)($item['text'] ?? '') : (string)$item);
        if ($text !== '') {
            $out[] = $text;
        }
    }
    return $out;
}

function research_clear_suggestions(PDO $db): void
{
    $db->prepare("UPDATE meta SET suggestions = '' WHERE id = 1")->execute();
}

function research_designs_stale(PDO $db): bool
{
    if (research_live_options($db) === []) {
        return false;
    }
    $view = research_status_view($db);
    if ((int)$view['ingest'] > 0 || (int)$view['reevaluate'] > 0) {
        return false;
    }
    if ((int)research_meta($db)['ingest_since_reflect'] > 0) {
        return false;
    }
    if ((int)$view['testing'] > 0 || (int)$view['proposed'] > 0) {
        return false;
    }
    return (int)research_meta($db)['cycle'] > (int)(research_meta($db)['options_cycle'] ?? 0);
}

function research_improve_due(PDO $db): bool
{
    if (research_live_options($db) === []) {
        return false;
    }
    $view = research_status_view($db);
    if ((int)$view['hypotheses'] < 1) {
        return false;
    }
    if ((int)$view['ingest'] > 0 || (int)$view['reevaluate'] > 0) {
        return false;
    }
    if ((int)research_meta($db)['ingest_since_reflect'] > 0) {
        return false;
    }
    if ((int)$view['testing'] > 0 || (int)$view['proposed'] > 0) {
        return false;
    }
    return true;
}

function research_options_due(PDO $db): bool
{
    if (research_live_options($db) !== []) {
        return research_designs_stale($db);
    }
    $view = research_status_view($db);
    if ((int)$view['hypotheses'] < 1) {
        return false;
    }
    if ((int)$view['ingest'] > 0 || (int)$view['reevaluate'] > 0) {
        return false;
    }
    if ((int)research_meta($db)['ingest_since_reflect'] > 0) {
        return false;
    }
    if (research_answers(research_board_nodes($db)) !== []) {
        return true;
    }
    if ((int)$view['testing'] > 0 || (int)$view['proposed'] > 0) {
        return false;
    }
    foreach ($view['lines'] as $line) {
        if (in_array((string)$line['status'], ['supported', 'narrowed'], true)) {
            return true;
        }
    }
    return false;
}

function research_options_snapshot(array $nodes): array
{
    $out = [];
    foreach (research_answers($nodes) as $answer) {
        $fit = trim((string)($answer['insight'] ?? ''));
        $out[] = [
            'title' => (string)$answer['statement'],
            'fit' => $fit !== '' ? $fit : (string)$answer['statement'],
            'cost' => '',
            'uncertain' => '',
        ];
        if (count($out) >= 3) {
            break;
        }
    }
    return $out;
}

function research_normalize_options($raw): array
{
    if (is_string($raw)) {
        $decoded = json_decode($raw, true);
        $raw = is_array($decoded) ? $decoded : null;
    }
    if (is_array($raw) && !array_is_list($raw)) {
        $raw = [$raw];
    }
    if (!is_array($raw) || $raw === []) {
        throw new InvalidArgumentException('Pass options, a list of suggested solutions or designs.');
    }
    $out = [];
    foreach (array_slice($raw, 0, 5) as $item) {
        if (!is_array($item)) {
            throw new InvalidArgumentException('Each option is an object with title, fit, cost, and uncertain.');
        }
        $title = trim((string)($item['title'] ?? $item['statement'] ?? ''));
        $fit = trim((string)($item['fit'] ?? $item['summary'] ?? ''));
        $cost = trim((string)($item['cost'] ?? ''));
        $uncertain = trim((string)($item['uncertain'] ?? ''));
        if ($title === '' || $fit === '') {
            throw new InvalidArgumentException('Each option needs a title and how it meets the brief.');
        }
        if (strlen($title) > 200 || strlen($fit) > 800 || strlen($cost) > 400 || strlen($uncertain) > 400) {
            throw new InvalidArgumentException('Shorten the option.');
        }
        $out[] = ['title' => $title, 'fit' => $fit, 'cost' => $cost, 'uncertain' => $uncertain];
    }
    return $out;
}

function research_commit_options(PDO $db, array $args): array
{
    $options = research_normalize_options($args['options'] ?? $args['items'] ?? null);
    $lessons = $db->query("SELECT statement FROM hypotheses WHERE status IN ('refuted', 'parked')")->fetchAll(PDO::FETCH_ASSOC);
    $kept = [];
    foreach ($options as $option) {
        if (!research_option_ruled_out($option, $lessons)) {
            $kept[] = $option;
        }
    }
    if ($kept === []) {
        throw new InvalidArgumentException('Those designs rest on a refuted or parked idea. Suggest a design that still meets the brief.');
    }
    $options = $kept;
    $cycle = (int)research_meta($db)['cycle'];
    $db->prepare('UPDATE meta SET options = ?, options_state = ?, options_note = ?, options_cycle = ? WHERE id = 1')
        ->execute([json_encode($options, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), 'draft', '', $cycle]);
    research_clear_suggestions($db);
    return [
        'kind' => 'options',
        'options' => $options,
        'message' => 'Suggested designs recorded. They stay drafts while work continues.',
    ];
}

function research_brief(PDO $db, string $slug, array $args): void
{
    $hasQuestion = array_key_exists('question', $args);
    $hasScope = array_key_exists('scope', $args);
    if (!$hasQuestion && !$hasScope) {
        research_out(['message' => 'Pass question or scope.'], 1);
    }
    $meta = research_meta($db);
    $question = $hasQuestion ? trim((string)$args['question']) : (string)$meta['question'];
    $scope = $hasScope ? trim((string)$args['scope']) : (string)$meta['scope'];
    if ($question === '') {
        research_out(['message' => 'The goal cannot be empty.'], 1);
    }
    if (strlen($question) > 4000 || strlen($scope) > 4000) {
        research_out(['message' => 'Shorten the goal or the requirements.'], 1);
    }
    $changed = $question !== (string)$meta['question'] || $scope !== (string)$meta['scope'];
    $db->prepare('UPDATE meta SET question = ?, scope = ? WHERE id = 1')->execute([$question, $scope]);
    if ($changed) {
        $rows = $db->query("SELECT id, insight FROM hypotheses WHERE status IN ('supported', 'narrowed', 'refuted')")->fetchAll(PDO::FETCH_ASSOC);
        $upd = $db->prepare("UPDATE hypotheses SET status = 'testing', confidence = 'low', insight = ?, needs_review = 0 WHERE id = ?");
        foreach ($rows as $row) {
            $insight = trim((string)$row['insight']);
            if ($insight !== '' && !str_starts_with($insight, 'Previous: ')) {
                $insight = 'Previous: ' . $insight;
            }
            if (strlen($insight) > 500) {
                $insight = substr($insight, 0, 497) . '...';
            }
            $upd->execute([$insight, (int)$row['id']]);
        }
        research_clear_options($db);
        $db->prepare('UPDATE meta SET ingest_since_reflect = 1 WHERE id = 1')->execute();
        research_propagate($db);
    }
    research_out([
        'name' => $slug,
        'question' => $question,
        'scope' => $scope,
        'message' => $changed
            ? 'The brief changed. Settled ideas are open again. Parked ideas stay parked.'
            : 'The brief is unchanged.',
        'view' => research_status_view($db),
    ]);
}

function research_restart(PDO $db, string $slug, array $row): void
{
    $id = (int)$row['id'];
    $blocked = research_ancestor_parked(research_hypothesis_index($db), $id);
    if ($blocked > 0) {
        research_out(['message' => 'Hypothesis #' . $id . ' is under a closed idea #' . $blocked . '. Continue that one first.'], 1);
    }
    $db->prepare("UPDATE hypotheses SET status = 'testing', needs_review = 0, direction = '' WHERE id = ?")->execute([$id]);
    $closed = research_park_descendants($db, $id);
    $db->prepare('UPDATE meta SET ingest_since_reflect = 1 WHERE id = 1')->execute();
    research_propagate($db);
    $message = 'Hypothesis #' . $id . ' is testing again.';
    if ($closed === 1) {
        $message .= ' One node under it is parked.';
    } elseif ($closed > 1) {
        $message .= ' ' . $closed . ' nodes under it are parked.';
    }
    research_out([
        'name' => $slug,
        'id' => $id,
        'message' => $message,
        'view' => research_status_view($db),
    ]);
}

function research_options(PDO $db, string $slug, array $args): void
{
    research_out([
        'name' => $slug,
        'options_state' => research_live_options($db) === [] ? '' : 'draft',
        'options' => research_live_options($db),
        'message' => 'Suggested designs stay drafts. Work continues until the mission is turned off.',
        'view' => research_status_view($db),
    ]);
}

function research_out(array $data, int $code = 0): void
{
    if (!isset($data['status'])) {
        $data['status'] = $code === 0 ? 'success' : 'error';
    }
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit($code);
}

function research_mission(array $args): void
{
    $title = trim((string)($args['title'] ?? ''));
    $question = trim((string)($args['question'] ?? ''));
    $scope = trim((string)($args['scope'] ?? ''));
    if ($title === '') {
        $title = $question;
    }
    if ($question === '') {
        $question = $title;
    }
    if ($title === '' || $question === '') {
        research_out(['message' => 'Pass question, or title and question.'], 1);
    }
    $slug = research_slugify($title);
    $path = research_db_path($slug);
    if (is_file($path)) {
        $db = research_connect($path);
        research_migrate($db);
        research_assert_schema($db);
        $meta = research_meta($db);
        if (research_key($meta['title']) !== research_key($title)) {
            research_out(['message' => 'That slug is already ' . $meta['title'] . '. Pass a more specific title. Do not add a number.'], 1);
        }
        research_out([
            'name' => $slug,
            'existing' => true,
            'message' => 'Mission ' . $slug . ' already exists. Use this slug. Do not create another file or another task.',
        ]);
    }
    $dir = dirname($path);
    if (!is_dir($dir) && !mkdir($dir, 0775, true) && !is_dir($dir)) {
        research_out(['message' => 'Could not create the database folder.'], 1);
    }
    $db = research_connect($path);
    research_create_schema($db);
    $insert = $db->prepare('INSERT INTO meta (id, schema_version, title, question, scope) VALUES (1, ?, ?, ?, ?)');
    $insert->execute([RESEARCH_SCHEMA, $title, $question, $scope]);
    research_out([
        'name' => $slug,
        'existing' => false,
        'message' => 'Mission ' . $slug . ' is database/research-' . $slug . '.db. It is on the Research tab. Do not create a task and do not write steps.',
    ]);
}

function research_add(PDO $db, string $slug, array $args): void
{
    $title = trim((string)($args['title'] ?? ''));
    $path = trim((string)($args['path'] ?? ''));
    $url = trim((string)($args['url'] ?? ''));
    $text = trim((string)($args['text'] ?? ''));
    $year = trim((string)($args['year'] ?? ''));
    $authors = trim((string)($args['authors'] ?? ''));
    if ($title === '') {
        $title = $path !== '' ? basename($path) : ($url !== '' ? $url : 'Untitled source');
    }
    $kind = 'text';
    $dedupe = '';
    $skip = '';
    if ($path !== '') {
        $kind = 'file';
        $full = research_project_file($path);
        $dedupe = 'path:' . ltrim(str_replace('\\', '/', $path), '/');
        if ($text === '') {
            $text = research_read_source($full, $skip);
        }
    } elseif ($url !== '') {
        $kind = 'url';
        $dedupe = 'url:' . $url;
    } elseif ($text !== '') {
        $dedupe = 'text:' . hash('sha256', $title . "\n" . $text);
    } else {
        research_out(['message' => 'Pass path, url, or text.'], 1);
    }
    $found = $db->prepare('SELECT * FROM sources WHERE dedupe = ?');
    $found->execute([$dedupe]);
    $existing = $found->fetch(PDO::FETCH_ASSOC);
    if ($existing) {
        $sourceId = (int)$existing['id'];
        if (research_source_chunk_count($db, $sourceId) > 0) {
            research_finish_ref($db, 'ingest:source:' . $sourceId);
            research_out([
                'name' => $slug,
                'source_id' => $sourceId,
                'existing' => true,
                'message' => 'Source already registered as #' . $sourceId . '.',
            ]);
        }
        if ($text === '') {
            if ($url !== '') {
                research_enqueue($db, 'ingest', 20, ['source_id' => $sourceId, 'url' => $url], 'ingest:source:' . $sourceId);
            }
            research_out([
                'name' => $slug,
                'source_id' => $sourceId,
                'existing' => true,
                'message' => 'Source #' . $sourceId . ' still needs the page text. Fetch the url, then call add with name, url, title, and text.',
            ]);
        }
    } else {
        $status = $text === '' && $skip !== '' ? 'skipped' : 'queued';
        $insert = $db->prepare('INSERT INTO sources (title, year, authors, path, url, kind, status, skip_reason, dedupe) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
        $insert->execute([$title, $year, $authors, $path, $url, $kind, $status, $skip, $dedupe]);
        $sourceId = (int)$db->lastInsertId();
        if ($status === 'skipped') {
            research_out([
                'name' => $slug,
                'source_id' => $sourceId,
                'message' => 'Source #' . $sourceId . ' skipped. ' . $skip,
            ]);
        }
    }
    if ($text === '') {
        research_enqueue($db, 'ingest', 20, ['source_id' => $sourceId, 'url' => $url], 'ingest:source:' . $sourceId);
        research_out([
            'name' => $slug,
            'source_id' => $sourceId,
            'message' => 'Source #' . $sourceId . ' is queued to fetch. The next pass returns that url.',
        ]);
    }
    $chunks = research_split($text);
    if ($chunks === []) {
        $db->prepare("UPDATE sources SET status = 'skipped', skip_reason = ? WHERE id = ?")->execute(['No text could be read.', $sourceId]);
        research_finish_ref($db, 'ingest:source:' . $sourceId);
        research_out(['name' => $slug, 'source_id' => $sourceId, 'message' => 'Source #' . $sourceId . ' skipped. No text could be read.']);
    }
    $ins = $db->prepare('INSERT INTO chunks (source_id, section, text, position) VALUES (?, ?, ?, ?)');
    $n = 0;
    foreach ($chunks as $index => $chunk) {
        $ins->execute([$sourceId, $chunk['section'], $chunk['text'], $index + 1]);
        $chunkId = (int)$db->lastInsertId();
        research_enqueue($db, 'ingest', 20, ['chunk_id' => $chunkId, 'source_id' => $sourceId], 'ingest:chunk:' . $chunkId);
        $n++;
    }
    $db->prepare("UPDATE sources SET status = 'chunked', skip_reason = '' WHERE id = ?")->execute([$sourceId]);
    research_finish_ref($db, 'ingest:source:' . $sourceId);
    research_out([
        'name' => $slug,
        'source_id' => $sourceId,
        'chunks' => $n,
        'message' => 'Source #' . $sourceId . ' split into ' . $n . ' chunks.',
    ]);
}

function research_next_out(PDO $db, array $data, int $code = 0): void
{
    $meta = research_meta($db);
    $data['question'] = (string)$meta['question'];
    $data['scope'] = (string)$meta['scope'];
    $suggestions = research_suggestions_list($db);
    if ($suggestions !== []) {
        $data['suggestions'] = $suggestions;
        $data['message'] = trim((string)($data['message'] ?? '') . ' User suggestions to consider: ' . implode(' | ', $suggestions) . '.');
    }
    research_out($data, $code);
}

function research_next(PDO $db, string $slug): void
{
    research_reclaim($db);
    research_quiesce_parked($db);
    research_auto_promote($db);
    $view = research_status_view($db);
    if (research_options_state($db) === 'proposed' || research_options_state($db) === 'accepted') {
        $db->prepare("UPDATE meta SET options_state = 'draft' WHERE id = 1")->execute();
    }
    if ((int)$view['hypotheses'] === 0) {
        research_next_out($db, [
            'name' => $slug,
            'stage' => 'propose',
            'message' => 'No hypotheses yet. Call commit once. Do not call next again. Do not call add. Do not call idea. ' . research_commit_reflect_call($slug, 'one to four words', 0) . ' At most three roots. A root is a short title of that direction, not a sentence. Do not ingest.',
        ]);
    }
    $directed = research_open_direction($db);
    if ($directed) {
        research_next_out($db, research_direction_packet($db, $slug, $directed));
    }
    $row = research_queue_row($db, 'reevaluate');
    if ($row) {
        research_lease($db, (int)$row['id']);
        research_next_out($db, research_packet($db, $slug, 'reevaluate', $row));
    }
    $meta = research_meta($db);
    $cycle = (int)$meta['cycle'];
    if ($cycle > 0 && $cycle % 50 === 0 && (int)$meta['last_lint_cycle'] < $cycle) {
        research_next_out($db, research_lint_packet($db, $slug));
    }
    if (research_options_due($db)) {
        research_next_out($db, research_options_packet($db, $slug));
    }
    if (research_auto_conclude($db)) {
        research_next_out($db, research_conclude_packet($db, $slug));
    }
    if (research_improve_due($db) && !research_designs_stale($db)) {
        research_next_out($db, research_improve_packet($db, $slug));
    }
    if ((int)$meta['ingest_since_reflect'] >= 10) {
        research_next_out($db, research_reflect_packet($db, $slug));
    }
    $row = research_queue_row($db, 'ingest');
    while ($row) {
        $payload = json_decode((string)$row['payload'], true);
        $fetch = is_array($payload) && !empty($payload['url']) && empty($payload['chunk_id']);
        if ($fetch && research_fetch_done($db, $payload)) {
            $sourceId = (int)($payload['source_id'] ?? 0);
            if ($sourceId > 0) {
                research_finish_ref($db, 'ingest:source:' . $sourceId);
            } else {
                $db->prepare("UPDATE queue SET status = 'done' WHERE id = ?")->execute([(int)$row['id']]);
            }
            $row = research_queue_row($db, 'ingest');
            continue;
        }
        research_lease($db, (int)$row['id']);
        $stage = $fetch ? 'fetch' : 'ingest';
        research_next_out($db, research_packet($db, $slug, $stage, $row));
    }
    if ((int)$meta['ingest_since_reflect'] > 0 || research_search_due($db)) {
        research_next_out($db, research_reflect_packet($db, $slug));
    }
    if ((int)$view['testing'] > 0) {
        research_next_out($db, research_reflect_packet($db, $slug));
    }
    if (research_suggestions_list($db) !== []) {
        research_next_out($db, research_reflect_packet($db, $slug));
    }
    research_next_out($db, [
        'name' => $slug,
        'stage' => 'idle',
        'message' => 'Idle. No chunks and no reevaluations are waiting.',
        'view' => ['title' => $view['title'], 'cycle' => $view['cycle'], 'hypotheses' => $view['hypotheses'], 'testing' => $view['testing'], 'ingest' => $view['ingest']],
    ]);
}

function research_decode_arg($value)
{
    if (!is_string($value)) {
        return $value;
    }
    $decoded = json_decode($value, true);
    return is_array($decoded) ? $decoded : $value;
}

function research_commit_hint(string $slug): string
{
    $name = $slug !== '' ? $slug : 'mission';
    return 'Pass kind next to action. A delta is {"action":"commit","name":"' . $name . '","kind":"delta","chunk_id":25,"items":[{"kind":"reinforces","claim_id":10}]}. A reflect judges the existing ideas. Settle one, add falsification queries, or add a child only when those ideas are not sufficient. A reflect is {"action":"commit","name":"' . $name . '","kind":"reflect","hypotheses":[],"queries":["one plain search"]}. Suggested designs are {"action":"commit","name":"' . $name . '","kind":"options","options":[{"title":"one design","fit":"how it meets the brief","cost":"what it needs","uncertain":"what is still open"}]}. kind is delta, topic, reflect, lint, or options.';
}

function research_commit_reflect_call(string $slug, string $statement, int $parentId): string
{
    $statement = str_replace(['\\', '"'], ['\\\\', '\\"'], $statement);
    return '{"action":"commit","name":"' . $slug . '","kind":"reflect","hypotheses":[{"statement":"' . $statement . '","status":"proposed","parent_id":' . $parentId . '}]}';
}

function research_commit_delta_call(string $slug, int $chunkId, string $item): string
{
    return '{"action":"commit","name":"' . $slug . '","kind":"delta","chunk_id":' . $chunkId . ',"items":[' . $item . ']}';
}

function research_add_statement(array $args): string
{
    $text = trim((string)($args['statement'] ?? ''));
    if ($text !== '') {
        return $text;
    }
    $raw = research_decode_arg($args['text'] ?? '');
    if (is_array($raw)) {
        if (array_is_list($raw)) {
            $raw = $raw[0] ?? '';
        } else {
            $raw = $raw['statement'] ?? $raw['text'] ?? '';
        }
    }
    return trim((string)$raw);
}

function research_normalize_commit(array $args): array
{
    $kind = strtolower(trim((string)($args['kind'] ?? '')));
    $itemKinds = ['reinforces', 'extends', 'contradicts', 'temporally_invalidates', 'novel'];
    if (in_array($kind, $itemKinds, true)) {
        if (!array_key_exists('items', $args) && !array_key_exists('chunks', $args)) {
            $claims = research_decode_arg($args['claims'] ?? null);
            if (is_numeric($claims)) {
                $args['items'] = [['kind' => $kind, 'claim_id' => (int)$claims]];
                unset($args['claims']);
            }
        }
        $args['kind'] = 'delta';
        $kind = 'delta';
    }
    if (!in_array($kind, ['delta', 'topic', 'reflect', 'lint', 'options'], true)) {
        foreach (['delta', 'topic', 'reflect', 'lint', 'options'] as $wrapped) {
            if (!array_key_exists($wrapped, $args)) {
                continue;
            }
            $body = research_decode_arg($args[$wrapped]);
            $args['kind'] = $wrapped;
            $kind = $wrapped;
            if ($wrapped === 'lint' || !is_array($body)) {
                break;
            }
            if (array_is_list($body)) {
                $body = is_array($body[0] ?? null) ? $body[0] : [];
            }
            foreach (['chunk_id', 'items', 'topic_id', 'synthesis', 'claims', 'hypotheses', 'topic_ids', 'options'] as $key) {
                if (!array_key_exists($key, $args) && array_key_exists($key, $body)) {
                    $args[$key] = $body[$key];
                }
            }
            break;
        }
    }
    if (!in_array($kind, ['delta', 'topic', 'reflect', 'lint', 'options'], true)) {
        $items = $args['items'] ?? $args['chunks'] ?? null;
        if ($items === null && is_array($args['claims'] ?? null)) {
            $items = $args['claims'];
        }
        if ((int)($args['chunk_id'] ?? 0) > 0 && $items !== null) {
            $args['kind'] = 'delta';
        } elseif (isset($args['hypotheses']) || isset($args['hypothesis'])) {
            $args['kind'] = 'reflect';
        } elseif (isset($args['options'])) {
            $args['kind'] = 'options';
        }
    }
    return $args;
}

function research_normalize_call(array $args): array
{
    $action = strtolower(trim((string)($args['action'] ?? '')));
    if ($action === 'reflect') {
        $args['action'] = 'commit';
        if (trim((string)($args['kind'] ?? '')) === '') {
            $args['kind'] = 'reflect';
        }
        $action = 'commit';
    }
    if ($action === 'add' && array_key_exists('parent_id', $args)) {
        $args = [
            'action' => 'commit',
            'name' => (string)($args['name'] ?? ''),
            'kind' => 'reflect',
            'hypotheses' => [[
                'statement' => research_add_statement($args),
                'status' => 'proposed',
                'parent_id' => (int)$args['parent_id'],
            ]],
        ];
        return $args;
    }
    if ($action === 'commit') {
        return research_normalize_commit($args);
    }
    return $args;
}

function research_commit(PDO $db, string $slug, array $args): void
{
    $args = research_normalize_commit($args);
    $kind = strtolower(trim((string)($args['kind'] ?? '')));
    if (!in_array($kind, ['delta', 'topic', 'reflect', 'lint', 'options'], true)) {
        research_out(['message' => research_commit_hint($slug)], 1);
    }
    $db->beginTransaction();
    try {
        if ($kind === 'delta') {
            $result = research_commit_delta($db, $slug, $args);
        } elseif ($kind === 'topic') {
            $result = research_commit_topic($db, $args);
        } elseif ($kind === 'reflect') {
            $result = research_commit_reflect($db, $args);
        } elseif ($kind === 'options') {
            $result = research_commit_options($db, $args);
        } else {
            $result = research_commit_lint($db);
        }
        $db->commit();
    } catch (Throwable $e) {
        if ($db->inTransaction()) {
            $db->rollBack();
        }
        research_out(['message' => $e->getMessage()], 1);
    }
    $result['name'] = $slug;
    $view = research_status_view($db);
    unset($view['lines'], $view['open_contradictions']);
    $result['view'] = $view;
    research_out($result);
}

function research_review(PDO $db, string $slug, array $args): void
{
    $id = (int)($args['id'] ?? 0);
    $decision = strtolower(trim((string)($args['decision'] ?? '')));
    $statement = trim((string)($args['statement'] ?? ''));
    $hasDirection = array_key_exists('direction', $args);
    $direction = $hasDirection ? trim((string)$args['direction']) : null;
    if ($id <= 0) {
        research_out(['message' => 'Pass the hypothesis id.'], 1);
    }
    if (!in_array($decision, ['testing', 'parked', 'noted', 'restart', ''], true) || ($decision === '' && $statement === '' && !$hasDirection)) {
        research_out(['message' => 'decision is testing, parked, noted, or restart, or pass statement or direction.'], 1);
    }
    $row = research_one($db, 'SELECT * FROM hypotheses WHERE id = ?', [$id]);
    if (!$row) {
        research_out(['message' => 'No hypothesis #' . $id . '.'], 1);
    }
    if ($decision === 'restart') {
        research_restart($db, $slug, $row);
    }
    $status = $decision === '' || $decision === 'noted' ? (string)$row['status'] : $decision;
    $text = $statement !== '' ? $statement : (string)$row['statement'];
    if (strlen($text) > 400) {
        research_out(['message' => 'The hypothesis statement is too long.'], 1);
    }
    if ($statement !== '' && (int)$row['parent_id'] === 0 && research_title_words($text) > 4) {
        research_out(['message' => 'A direction title is one to four words.'], 1);
    }
    $note = $decision === 'parked' ? '' : ($hasDirection ? (string)$direction : (string)$row['direction']);
    if (strlen($note) > 300) {
        research_out(['message' => 'Shorten the direction to 300 characters.'], 1);
    }
    $blocked = research_ancestor_parked(research_hypothesis_index($db), $id);
    if ($blocked > 0) {
        $reopen = $decision === 'testing' || ($note !== '' && (string)$row['status'] === 'parked');
        $steer = $note !== '' && $note !== trim((string)$row['direction']);
        if ($reopen || $steer) {
            research_out(['message' => 'Hypothesis #' . $id . ' is under a closed idea #' . $blocked . '. Continue that one first. A finding there stays, and it gets no children.'], 1);
        }
    }
    if ($decision === '' && $note !== '' && (string)$row['status'] === 'parked') {
        $status = 'testing';
    }
    $flag = (int)$row['needs_review'];
    if ($decision !== '') {
        $flag = 0;
    }
    $db->prepare('UPDATE hypotheses SET status = ?, statement = ?, direction = ?, needs_review = ? WHERE id = ?')->execute([$status, $text, $note, $flag, $id]);
    if ($status === 'testing' && (string)$row['status'] !== 'testing') {
        $meta = research_meta($db);
        $queued = research_count_where($db, "SELECT COUNT(*) FROM queue WHERE status != 'done'");
        if ((int)$meta['ingest_since_reflect'] === 0 && $queued === 0) {
            $db->prepare('UPDATE meta SET ingest_since_reflect = 1 WHERE id = 1')->execute();
        }
    }
    $closed = $decision === 'parked' ? research_park_branch($db, $id) : 0;
    $message = 'Hypothesis #' . $id . ' is ' . $status . '.';
    if ($closed === 1) {
        $message .= ' One open node on that branch is parked too.';
    } elseif ($closed > 1) {
        $message .= ' ' . $closed . ' open nodes on that branch are parked too.';
    }
    research_out([
        'name' => $slug,
        'id' => $id,
        'message' => $message,
        'view' => research_status_view($db),
    ]);
}

function research_title_words(string $statement): int
{
    $parts = preg_split('/\s+/u', trim($statement)) ?: [];
    $count = 0;
    foreach ($parts as $part) {
        if ($part !== '') {
            $count++;
        }
    }
    return $count;
}

function research_idea(PDO $db, string $slug, array $args): void
{
    $statement = trim((string)($args['statement'] ?? ''));
    $parentId = (int)($args['parent_id'] ?? 0);
    if ($statement === '') {
        research_out(['message' => 'Write the idea.'], 1);
    }
    if (strlen($statement) > 400) {
        research_out(['message' => 'Shorten it to 400 characters.'], 1);
    }
    if ($parentId < 0) {
        research_out(['message' => 'Pass the parent idea.'], 1);
    }
    if ($parentId === 0 && research_title_words($statement) > 4) {
        research_out(['message' => 'A direction title is one to four words.'], 1);
    }
    if ($parentId > 0) {
        $parent = research_one($db, 'SELECT id, parent_id, status FROM hypotheses WHERE id = ?', [$parentId]);
        if (!$parent) {
            research_out(['message' => 'No hypothesis #' . $parentId . '.'], 1);
        }
        $index = research_hypothesis_index($db);
        $index[$parentId] = $parent;
        $blocked = in_array((string)$parent['status'], ['parked', 'refuted'], true) ? $parentId : research_ancestor_parked($index, $parentId);
        if ($blocked > 0) {
            research_out(['message' => 'Hypothesis #' . $blocked . ' is closed. It closes the open cards under it. A finding there stays, and it gets no children.'], 1);
        }
    }
    $db->prepare('INSERT INTO hypotheses (statement, status, confidence, claim_ids, falsification, needs_review, parent_id, insight, direction, inherited) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?)')
        ->execute([$statement, 'testing', 'low', '', '', $parentId, '', '', '']);
    research_out([
        'name' => $slug,
        'id' => (int)$db->lastInsertId(),
        'message' => 'Idea added.',
        'view' => research_status_view($db),
    ]);
}

function research_commit_delta(PDO $db, string $slug, array $args): array
{
    $items = $args['items'] ?? $args['chunks'] ?? $args['claims'] ?? null;
    if (is_string($items)) {
        $decoded = json_decode($items, true);
        $items = is_array($decoded) ? $decoded : null;
    }
    if (is_array($items) && !array_is_list($items)) {
        $items = [$items];
    }
    $chunkId = (int)($args['chunk_id'] ?? 0);
    if ($chunkId <= 0 && is_array($items)) {
        foreach ($items as $item) {
            if (is_array($item) && (int)($item['chunk_id'] ?? 0) > 0) {
                $chunkId = (int)$item['chunk_id'];
                break;
            }
        }
    }
    if ($chunkId <= 0) {
        throw new InvalidArgumentException('Pass chunk_id. ' . research_commit_hint($slug));
    }
    $chunk = research_one($db, 'SELECT * FROM chunks WHERE id = ?', [$chunkId]);
    if (!$chunk) {
        throw new InvalidArgumentException('No chunk #' . $chunkId . '. chunk_id is the chunk_id on the ingest packet.');
    }
    if (!is_array($items) || $items === []) {
        throw new InvalidArgumentException('Pass items, a list of claims judged against this chunk. Each one is {"kind":"reinforces","claim_id":20}. The argument name is items.');
    }
    $meta = research_meta($db);
    $cycle = (int)$meta['cycle'] + 1;
    $touched = [];
    $review = false;
    foreach ($items as $item) {
        if (!is_array($item)) {
            throw new InvalidArgumentException('Each item is an object with kind and text.');
        }
        $itemChunk = (int)($item['chunk_id'] ?? 0);
        if ($itemChunk > 0 && $itemChunk !== $chunkId) {
            throw new InvalidArgumentException('One commit judges chunk #' . $chunkId . '. Pass that chunk_id once.');
        }
        $kind = strtolower(trim((string)($item['kind'] ?? $item['change'] ?? '')));
        if (!in_array($kind, ['reinforces', 'extends', 'contradicts', 'temporally_invalidates', 'novel'], true)) {
            throw new InvalidArgumentException('Item kind is reinforces, extends, contradicts, temporally_invalidates, or novel.');
        }
        $claimId = (int)($item['claim_id'] ?? 0);
        if ($claimId <= 0 && array_key_exists('claim_ids', $item)) {
            $listed = research_id_list($item['claim_ids']);
            $ids = $listed === '' ? [] : explode(',', $listed);
            if (count($ids) > 1) {
                throw new InvalidArgumentException('Name one claim_id on this item. Put each other claim in its own item. Example: {"kind":"reinforces","claim_id":1}.');
            }
            $claimId = (int)($ids[0] ?? 0);
        }
        $text = trim((string)($item['text'] ?? ''));
        if (in_array($kind, ['reinforces', 'contradicts', 'temporally_invalidates'], true)) {
            if ($claimId <= 0) {
                throw new InvalidArgumentException('Pass claim_id as a number, for example {"kind":"' . $kind . '","claim_id":1}. Do not pass claim_ids.');
            }
            $claim = research_one($db, 'SELECT * FROM claims WHERE id = ?', [$claimId]);
            if (!$claim) {
                $ids = $db->query('SELECT id FROM claims ORDER BY id LIMIT 12')->fetchAll(PDO::FETCH_COLUMN);
                $known = $ids === [] ? 'There are no claims yet.' : 'Claims you can name: ' . implode(', ', array_map('intval', $ids)) . '.';
                throw new InvalidArgumentException('No claim #' . $claimId . '. ' . $known . ' A sentence that is not already a claim is {"kind":"novel","text":"one sentence"}. Do not use a hypothesis id.');
            }
            if ($kind === 'reinforces') {
                $touched[] = $claimId;
            } else {
                $db->prepare("UPDATE claims SET status = 'contested' WHERE id = ? AND status != 'superseded'")->execute([$claimId]);
                $topicId = (int)$claim['topic_id'];
                $summary = trim((string)($item['summary'] ?? $text));
                if ($summary === '') {
                    $summary = 'Contested by chunk:' . $chunkId;
                }
                $db->prepare('INSERT INTO contradictions (summary, claim_ids, chunk_ids, settle_note, status, topic_id) VALUES (?, ?, ?, ?, ?, ?)')
                    ->execute([$summary, (string)$claimId, (string)$chunkId, trim((string)($item['settle_note'] ?? '')), 'open', $topicId > 0 ? $topicId : null]);
                if ($topicId > 0) {
                    research_enqueue($db, 'reevaluate', 10, [
                        'topic_id' => $topicId,
                        'chunk_id' => $chunkId,
                        'claim_ids' => [$claimId],
                    ], 'reevaluate:topic:' . $topicId . ':chunk:' . $chunkId);
                }
                $touched[] = $claimId;
            }
        } else {
            if ($text === '' || strlen($text) > 500) {
                throw new InvalidArgumentException('A new claim is one sentence, at most 500 characters.');
            }
            $norm = research_key($text);
            $same = research_one($db, 'SELECT id FROM claims WHERE norm = ?', [$norm]);
            if ($same) {
                throw new InvalidArgumentException('That claim already exists as #' . (int)$same['id'] . '. Use reinforces, extends, or contradicts.');
            }
            $topicId = research_topic_id($db, trim((string)($item['topic_title'] ?? 'General')), $cycle);
            $db->prepare('INSERT INTO claims (text, norm, status, topic_id, chunk_ids, superseded_by, cycle) VALUES (?, ?, ?, ?, ?, ?, ?)')
                ->execute([$text, $norm, 'confirmed', $topicId, (string)$chunkId, '', $cycle]);
            $touched[] = (int)$db->lastInsertId();
        }
        $db->prepare('INSERT INTO deltas (chunk_id, kind, claim_ids, cycle, note) VALUES (?, ?, ?, ?, ?)')
            ->execute([$chunkId, $kind, implode(',', $touched), $cycle, trim((string)($item['text'] ?? ''))]);
    }
    research_finish_ref($db, 'ingest:chunk:' . $chunkId);
    $sourceId = (int)$chunk['source_id'];
    $waiting = 0;
    $open = $db->prepare("SELECT payload FROM queue WHERE status != 'done' AND kind = 'ingest'");
    $open->execute();
    foreach ($open->fetchAll(PDO::FETCH_ASSOC) as $queued) {
        $payload = json_decode((string)$queued['payload'], true);
        if (is_array($payload) && (int)($payload['chunk_id'] ?? 0) > 0 && (int)($payload['source_id'] ?? 0) === $sourceId) {
            $waiting++;
        }
        if (is_array($payload) && (int)($payload['chunk_id'] ?? 0) > 0) {
            $owner = research_one($db, 'SELECT source_id FROM chunks WHERE id = ?', [(int)$payload['chunk_id']]);
            if ($owner && (int)$owner['source_id'] === $sourceId) {
                $waiting++;
            }
        }
    }
    $db->prepare("UPDATE sources SET status = ? WHERE id = ?")->execute([$waiting > 0 ? 'chunked' : 'done', $sourceId]);
    $db->prepare('UPDATE meta SET cycle = ?, ingest_since_reflect = ingest_since_reflect + 1 WHERE id = 1')->execute([$cycle]);
    return [
        'kind' => 'delta',
        'chunk_id' => $chunkId,
        'claim_ids' => $touched,
        'needs_review' => $review,
        'message' => 'Chunk ' . $chunkId . ' recorded. Claims ' . implode(', ', $touched) . '.',
    ];
}

function research_commit_topic(PDO $db, array $args): array
{
    $topicId = (int)($args['topic_id'] ?? 0);
    $topic = $topicId > 0 ? research_one($db, 'SELECT * FROM topics WHERE id = ?', [$topicId]) : null;
    if (!$topic) {
        throw new InvalidArgumentException('Pass topic_id.');
    }
    $synthesis = trim((string)($args['synthesis'] ?? ''));
    if ($synthesis === '' || strlen($synthesis) > 3200) {
        throw new InvalidArgumentException('Synthesis is required and must stay within 800 tokens.');
    }
    $sent = $args['claims'] ?? null;
    if (!is_array($sent)) {
        throw new InvalidArgumentException('Pass every claim on this topic. A missing claim is rejected.');
    }
    $have = $db->prepare('SELECT * FROM claims WHERE topic_id = ? ORDER BY id');
    $have->execute([$topicId]);
    $rows = $have->fetchAll(PDO::FETCH_ASSOC);
    $byId = [];
    foreach ($sent as $item) {
        if (!is_array($item) || (int)($item['id'] ?? 0) <= 0) {
            throw new InvalidArgumentException('Each claim needs id and status.');
        }
        $byId[(int)$item['id']] = $item;
    }
    foreach ($rows as $row) {
        $id = (int)$row['id'];
        if (!isset($byId[$id])) {
            throw new InvalidArgumentException('Claim #' . $id . ' is missing. Do not drop it.');
        }
    }
    $meta = research_meta($db);
    $cycle = (int)$meta['cycle'] + 1;
    foreach ($byId as $id => $item) {
        $known = false;
        foreach ($rows as $row) {
            if ((int)$row['id'] === $id) {
                $known = true;
                break;
            }
        }
        if (!$known) {
            throw new InvalidArgumentException('Claim #' . $id . ' is not on this topic.');
        }
        $status = strtolower(trim((string)($item['status'] ?? '')));
        if (!in_array($status, ['confirmed', 'contested', 'superseded'], true)) {
            throw new InvalidArgumentException('Claim status is confirmed, contested, or superseded.');
        }
        $by = trim((string)($item['superseded_by'] ?? ''));
        if ($status === 'superseded' && preg_match('/^chunk:\d+$/', $by) !== 1) {
            throw new InvalidArgumentException('A superseded claim needs superseded_by chunk:<id>.');
        }
        if ($status !== 'superseded') {
            $by = '';
        }
        $db->prepare('UPDATE claims SET status = ?, superseded_by = ? WHERE id = ?')->execute([$status, $by, $id]);
    }
    $db->prepare('UPDATE topics SET synthesis = ?, updated_cycle = ?, status = ? WHERE id = ?')
        ->execute([$synthesis, $cycle, 'active', $topicId]);
    $others = $args['topic_ids'] ?? [];
    if (is_array($others)) {
        foreach ($others as $other) {
            $otherId = (int)$other;
            if ($otherId <= 0 || $otherId === $topicId) {
                continue;
            }
            if (!research_one($db, 'SELECT id FROM topics WHERE id = ?', [$otherId])) {
                continue;
            }
            research_enqueue($db, 'reevaluate', 10, ['topic_id' => $otherId, 'chunk_id' => (int)($args['chunk_id'] ?? 0)], 'reevaluate:topic:' . $otherId . ':follow:' . $topicId);
        }
    }
    $chunkId = (int)($args['chunk_id'] ?? 0);
    if ($chunkId > 0) {
        research_finish_ref($db, 'reevaluate:topic:' . $topicId . ':chunk:' . $chunkId);
    }
    research_finish_ref($db, 'reevaluate:shorten:topic:' . $topicId);
    $db->prepare("UPDATE queue SET status = 'done' WHERE kind = 'reevaluate' AND status = 'leased' AND payload LIKE ?")
        ->execute(['%"topic_id":' . $topicId . '%']);
    $db->prepare('UPDATE meta SET cycle = ? WHERE id = 1')->execute([$cycle]);
    return [
        'kind' => 'topic',
        'topic_id' => $topicId,
        'needs_review' => false,
        'message' => 'Topic #' . $topicId . ' updated.',
    ];
}

function research_hypothesis_text(array $item): string
{
    foreach (['statement', 'claim', 'text', 'hypothesis'] as $key) {
        $text = trim((string)($item[$key] ?? ''));
        if ($text !== '') {
            return $text;
        }
    }
    return '';
}

function research_commit_reflect(PDO $db, array $args): array
{
    $items = $args['hypotheses'] ?? $args['hypothesis'] ?? $args['items'] ?? null;
    if (is_string($items)) {
        $decoded = json_decode($items, true);
        $items = is_array($decoded) ? $decoded : null;
    }
    if (is_array($items) && !array_is_list($items)) {
        $items = [$items];
    }
    if (!is_array($items)) {
        throw new InvalidArgumentException('Pass hypotheses, a list. The argument name is hypotheses. Each one is {"statement":"one to four words","status":"proposed","parent_id":0} for a root.');
    }
    $fresh = 0;
    foreach ($items as $item) {
        if (is_array($item) && (int)($item['id'] ?? 0) <= 0) {
            $fresh++;
        }
    }
    if ($fresh > 3) {
        throw new InvalidArgumentException('A reflect proposes at most three hypotheses.');
    }
    $had = research_count($db, 'hypotheses');
    if ($had > 0 && research_search_due($db) && $fresh > 0) {
        throw new InvalidArgumentException('These hypotheses are approved. Add falsification queries. Do not add a new hypothesis in this pass.');
    }
    $auto = research_auto_on($db);
    $conclude = research_auto_conclude($db);
    if ($auto && $conclude && $fresh > 0) {
        throw new InvalidArgumentException('The conclusion uses an existing idea. Do not add another.');
    }
    if ($conclude) {
        $moves = false;
        foreach ($items as $item) {
            if (!is_array($item)) {
                continue;
            }
            $nextStatus = strtolower(trim((string)($item['status'] ?? '')));
            if ((int)($item['id'] ?? 0) > 0 && in_array($nextStatus, ['supported', 'narrowed', 'refuted'], true)) {
                $moves = true;
            }
        }
        if (!$moves) {
            throw new InvalidArgumentException('Settle one existing idea. Set it to supported or narrowed and pass its insight. Leave every other branch as it is.');
        }
    }
    $review = false;
    $parents = [];
    $judged = 0;
    $rootsOk = research_count($db, 'hypotheses') === 0;
    foreach ($items as $item) {
        if (!is_array($item)) {
            throw new InvalidArgumentException('Each hypothesis is an object.');
        }
        $statement = research_hypothesis_text($item);
        $status = strtolower(trim((string)($item['status'] ?? 'proposed')));
        $confidenceGiven = array_key_exists('confidence', $item) && trim((string)$item['confidence']) !== '';
        $confidence = strtolower(trim((string)($item['confidence'] ?? 'low')));
        if (!in_array($status, ['proposed', 'testing', 'supported', 'narrowed', 'refuted', 'parked'], true)) {
            throw new InvalidArgumentException('Hypothesis status is proposed, testing, supported, narrowed, refuted, or parked.');
        }
        if (!in_array($confidence, ['low', 'moderate', 'high'], true)) {
            throw new InvalidArgumentException('Confidence is low, moderate, or high.');
        }
        $id = (int)($item['id'] ?? 0);
        if ($statement === '' && $id <= 0) {
            throw new InvalidArgumentException('Pass statement. A root is one to four words. A child is one sentence.');
        }
        if (strlen($statement) > 400) {
            throw new InvalidArgumentException('Shorten the statement to 400 characters.');
        }
        $claimIds = research_id_list($item['claim_ids'] ?? []);
        $falseText = trim((string)($item['falsification'] ?? ''));
        $insight = trim((string)($item['insight'] ?? ''));
        if (strlen($insight) > 500) {
            throw new InvalidArgumentException('Shorten the insight to 500 characters.');
        }
        if ($id <= 0) {
            if ($status !== 'proposed') {
                if (research_count($db, 'hypotheses') > 0) {
                    throw new InvalidArgumentException('The conclusion uses an existing idea. Pass its id. Do not add another.');
                }
                throw new InvalidArgumentException('A new hypothesis is proposed. Review sets it to testing.');
            }
            $parentId = (int)($item['parent_id'] ?? 0);
            if ($parentId < 0) {
                throw new InvalidArgumentException('parent_id is the parent hypothesis, or 0 for a root.');
            }
            if ($parentId === 0 && research_title_words($statement) > 4) {
                throw new InvalidArgumentException('A root is a short title of one to four words, not a sentence.');
            }
            research_lesson_clash($db, $statement, $falseText, $parentId);
            if ($parentId > 0) {
                $parent = research_one($db, 'SELECT * FROM hypotheses WHERE id = ?', [$parentId]);
                if (!$parent) {
                    throw new InvalidArgumentException('No parent hypothesis #' . $parentId . '.');
                }
                $parentStatus = (string)$parent['status'];
                $parentDirected = trim((string)$parent['direction']) !== '';
                $index = research_hypothesis_index($db);
                $blocked = in_array($parentStatus, ['parked', 'refuted'], true) ? $parentId : research_ancestor_parked($index, $parentId);
                if ($blocked > 0) {
                    throw new InvalidArgumentException('A parked or refuted hypothesis closes the open cards under it. A finding there stays, and it gets no children.');
                }
                $directedSettle = $parentDirected && in_array($parentStatus, ['supported', 'narrowed', 'refuted'], true);
                if ($parentStatus !== 'testing' && !$directedSettle) {
                    throw new InvalidArgumentException('A child hangs from a testing hypothesis. A settled hypothesis needs a direction.');
                }
                if (research_title_words($statement) <= 4) {
                    throw new InvalidArgumentException('A child is one full sentence, not a short title.');
                }
            } elseif (!$rootsOk) {
                throw new InvalidArgumentException('A new hypothesis needs parent_id. A root is only the first three.');
            }
            $stored = 'testing';
            $db->prepare('INSERT INTO hypotheses (statement, status, confidence, claim_ids, falsification, needs_review, parent_id, insight, direction, inherited) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
                ->execute([$statement, $stored, $confidence, $claimIds, $falseText, 0, $parentId, '', '', '']);
            if ($parentId > 0) {
                $parents[$parentId] = true;
            }
            continue;
        }
        $current = research_one($db, 'SELECT * FROM hypotheses WHERE id = ?', [$id]);
        if (!$current) {
            throw new InvalidArgumentException('No hypothesis #' . $id . '.');
        }
        if ($statement === '') {
            $statement = (string)$current['statement'];
        }
        if (!$confidenceGiven) {
            $confidence = (string)$current['confidence'];
        }
        $kids = research_one($db, 'SELECT COUNT(*) AS n FROM hypotheses WHERE parent_id = ?', [$id]);
        if ((int)($kids['n'] ?? 0) > 0) {
            $kept = trim(preg_replace('/\s+/u', ' ', (string)$current['statement']) ?? '');
            $next = trim(preg_replace('/\s+/u', ' ', $statement) ?? '');
            if ($next !== $kept) {
                throw new InvalidArgumentException('Hypothesis #' . $id . ' already has children. Its wording stays. Do not change it.');
            }
            $statement = (string)$current['statement'];
        }
        if ($insight === '') {
            $insight = (string)$current['insight'];
        }
        if (in_array($status, ['supported', 'narrowed', 'refuted'], true) && $insight === '') {
            throw new InvalidArgumentException('A settled hypothesis needs insight, one or two sentences.');
        }
        $flag = 0;
        if ($status === 'parked') {
            $flag = 0;
        }
        $db->prepare('UPDATE hypotheses SET statement = ?, status = ?, confidence = ?, claim_ids = ?, falsification = ?, needs_review = ?, insight = ? WHERE id = ?')
            ->execute([$statement, $status, $confidence, $claimIds, $falseText, $flag, $insight, $id]);
        if ($status !== (string)$current['status']) {
            $judged++;
        }
        if ($auto && in_array($status, ['parked', 'refuted'], true) && (string)$current['status'] !== $status) {
            research_park_branch($db, $id);
        }
    }
    foreach (array_keys($parents) as $parentId) {
        $db->prepare("UPDATE hypotheses SET direction = '' WHERE id = ?")->execute([$parentId]);
    }
    research_propagate($db);
    $queries = $args['queries'] ?? [];
    $added = 0;
    if (is_array($queries)) {
        foreach (array_slice($queries, 0, 5) as $query) {
            $query = trim((string)$query);
            if ($query === '' || strlen($query) > 300) {
                continue;
            }
            $dedupe = 'query:' . hash('sha256', $query);
            if (research_one($db, 'SELECT id FROM sources WHERE dedupe = ?', [$dedupe])) {
                continue;
            }
            $db->prepare('INSERT INTO sources (title, year, authors, path, url, kind, status, skip_reason, dedupe) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
                ->execute([$query, '', '', '', '', 'query', 'queued', '', $dedupe]);
            $sourceId = (int)$db->lastInsertId();
            $db->prepare('INSERT INTO chunks (source_id, section, text, position) VALUES (?, ?, ?, ?)')
                ->execute([$sourceId, 'falsification query', $query, 1]);
            $chunkId = (int)$db->lastInsertId();
            research_enqueue($db, 'ingest', 20, ['chunk_id' => $chunkId, 'source_id' => $sourceId, 'query' => $query], 'ingest:chunk:' . $chunkId);
            $added++;
        }
    }
    if ($had > 0 && $fresh > 0 && $added === 0) {
        throw new InvalidArgumentException('Add falsification queries for a new child.');
    }
    if ($had > 0 && $fresh === 0 && $added === 0 && $judged === 0) {
        throw new InvalidArgumentException('Judge the existing ideas. Settle one, add falsification queries, or add a child only when those ideas are not sufficient.');
    }
    $meta = research_meta($db);
    $cycle = (int)$meta['cycle'] + 1;
    $lint = (int)$meta['last_lint_cycle'];
    $testingNow = (int)$db->query("SELECT COUNT(*) FROM hypotheses WHERE status = 'testing'")->fetchColumn();
    $ingestFlag = 0;
    if ($testingNow > 0 && $added === 0 && research_count($db, 'sources') === 0) {
        if ($auto && $lint < $cycle) {
            $ingestFlag = 1;
        } else {
            $lint = $cycle;
        }
    }
    $db->prepare('UPDATE meta SET cycle = ?, ingest_since_reflect = ?, last_reflect_cycle = ?, last_lint_cycle = ? WHERE id = 1')
        ->execute([$cycle, $ingestFlag, $cycle, $lint]);
    research_clear_suggestions($db);
    return [
        'kind' => 'reflect',
        'needs_review' => $review,
        'queries' => $added,
        'message' => $review ? 'Hypotheses recorded. needs_review.' : 'Hypotheses recorded.',
    ];
}

function research_commit_lint(PDO $db): array
{
    $meta = research_meta($db);
    $cycle = (int)$meta['cycle'];
    $topics = $db->query('SELECT id, synthesis FROM topics')->fetchAll(PDO::FETCH_ASSOC);
    $flagged = 0;
    foreach ($topics as $topic) {
        if (strlen((string)$topic['synthesis']) <= 3200) {
            continue;
        }
        research_enqueue($db, 'reevaluate', 10, ['topic_id' => (int)$topic['id'], 'shorten' => true], 'reevaluate:shorten:topic:' . (int)$topic['id']);
        $flagged++;
    }
    $db->prepare('UPDATE meta SET last_lint_cycle = ? WHERE id = 1')->execute([$cycle]);
    return [
        'kind' => 'lint',
        'needs_review' => false,
        'message' => 'Lint recorded. ' . $flagged . ' topics queued to be shortened. Resolved contradictions stay.',
    ];
}

function research_packet(PDO $db, string $slug, string $stage, array $row): array
{
    $payload = json_decode((string)$row['payload'], true);
    if (!is_array($payload)) {
        $payload = [];
    }
    $packet = [
        'name' => $slug,
        'stage' => $stage,
        'queue_id' => (int)$row['id'],
    ];
    if (!empty($payload['url']) && empty($payload['chunk_id'])) {
        $source = research_one($db, 'SELECT id, title, year, url FROM sources WHERE id = ?', [(int)($payload['source_id'] ?? 0)]);
        $packet['source'] = $source ?: [];
        $packet['message'] = 'Fetch this url, then call add with name, url, title, and text. Do not judge an empty page.';
        return $packet;
    }
    $chunkId = (int)($payload['chunk_id'] ?? 0);
    $chunk = $chunkId > 0 ? research_one($db, 'SELECT c.*, s.title AS source_title, s.year AS source_year, s.id AS source_id FROM chunks c JOIN sources s ON s.id = c.source_id WHERE c.id = ?', [$chunkId]) : null;
    if ($stage === 'reevaluate') {
        $topicId = (int)($payload['topic_id'] ?? 0);
        $topic = research_one($db, 'SELECT id, title, synthesis, status FROM topics WHERE id = ?', [$topicId]);
        $claims = $db->prepare('SELECT id, text, status, chunk_ids, superseded_by FROM claims WHERE topic_id = ? ORDER BY id');
        $claims->execute([$topicId]);
        $packet['topic'] = $topic ?: [];
        $packet['claims'] = $claims->fetchAll(PDO::FETCH_ASSOC);
        $packet['chunk'] = $chunk ? research_public_chunk($chunk) : null;
        $packet['cited_chunks'] = research_cited_chunks($db, $packet['claims'], $chunkId);
        $packet['shorten'] = !empty($payload['shorten']) || ($topic && strlen((string)$topic['synthesis']) > 3200);
        $claimId = (int)($packet['claims'][0]['id'] ?? 1);
        $packet['message'] = 'Reevaluate topic #' . $topicId . ' only. Call commit once. Do not call next again. Do not call add. Do not call idea. {"action":"commit","name":"' . $slug . '","kind":"topic","topic_id":' . $topicId . ',"synthesis":"shorter synthesis","claims":[{"id":' . $claimId . ',"status":"confirmed"}]}';
        return $packet;
    }
    $packet['chunk_id'] = $chunkId;
    $packet['text'] = $chunk ? (string)$chunk['text'] : '';
    $packet['section'] = $chunk ? (string)$chunk['section'] : '';
    $packet['source'] = $chunk ? ['id' => (int)$chunk['source_id'], 'title' => (string)$chunk['source_title'], 'year' => (string)$chunk['source_year']] : [];
    $packet['claims'] = $chunk ? research_overlap($db, (string)$chunk['text']) : [];
    $packet['topics'] = research_topic_lines($db, (string)($packet['text'] ?? ''));
    $claimId = (int)($packet['claims'][0]['id'] ?? 0);
    $item = $claimId > 0
        ? '{"kind":"reinforces","claim_id":' . $claimId . '}'
        : '{"kind":"novel","text":"one sentence"}';
    $call = 'Call commit once. Do not call next again. Do not call add. Do not call idea. ' . research_commit_delta_call($slug, $chunkId, $item) . ' ';
    $lead = $packet['section'] === 'falsification query'
        ? 'This chunk is a falsification query. Search it with arxiv first, then web_search. If arxiv returns HTTP 429 or cannot be reached, call arxiv once more with the same query before web_search. If web_search is empty, try one shorter query, then fetch a known page with fetch_url. A paper weighs a little more than a web page when both bear on the claim. Read a paper that bears on it with arxiv action read. ' . $call
        : 'Judge this chunk only. ' . $call;
    $packet['message'] = $lead . ($claimId > 0
        ? 'claim_id is one number from claims. Do not pass claim_ids. A sentence that is not already a claim is {"kind":"novel","text":"one sentence"}.'
        : 'claims is empty. Do not invent a claim_id.');
    return $packet;
}

function research_search_due(PDO $db): bool
{
    $meta = research_meta($db);
    $testing = (int)$db->query("SELECT COUNT(*) FROM hypotheses WHERE status = 'testing'")->fetchColumn();
    if ($testing < 1 || research_count($db, 'sources') > 0) {
        return false;
    }
    if (research_count_where($db, "SELECT COUNT(*) FROM queue WHERE status != 'done'") > 0) {
        return false;
    }
    return (int)$meta['last_lint_cycle'] < (int)$meta['cycle'];
}

function research_reflect_packet(PDO $db, string $slug): array
{
    $view = research_status_view($db);
    return [
        'name' => $slug,
        'stage' => 'reflect',
        'phase' => 'ideate',
        'hypotheses' => research_tree_lines($view['lines']),
        'constraints' => research_constraints($db),
        'contradictions' => $view['open_contradictions'],
        'counts' => [
            'sources_left' => $view['ingest'],
            'open_contradictions' => count($view['open_contradictions']),
            'cycle' => $view['cycle'],
        ],
        'message' => research_search_due($db)
            ? 'Call commit once. Do not call next again. Do not call add. Do not call idea. These hypotheses are approved. For each testing hypothesis, add falsification queries, up to five in total. A query is searched with arxiv and the web on the next pass. Do not add a new hypothesis in this pass. Then stop.'
            : 'Call commit once. Do not call next again. Do not call add. Do not call idea. Judge the existing ideas against the goal and requirements. Settle a hypothesis that the evidence already supports, narrows, or refutes. Pass its id, status, insight, and confidence. Park a dead end. Add up to five falsification queries for ideas that still need checking. If you only add queries, pass hypotheses as an empty list. Add a child only when the existing ideas are not sufficient. A child is one full sentence, not a short title. A new child hangs from a testing hypothesis and includes parent_id. If you add a child, also add falsification queries. A settled hypothesis needs insight. Set confidence to high when that conclusion is an answer. Use moderate when it holds but is not yet an answer. That settles only that node. Every other testing branch stays testing. Read constraints.lessons. Do not restate a refuted or parked lesson. To revisit one, put counter #<id> in falsification. Do not read a paper in this pass. {"action":"commit","name":"' . $slug . '","kind":"reflect","hypotheses":[],"queries":["one plain search"]}',
    ];
}

function research_lint_packet(PDO $db, string $slug): array
{
    $over = [];
    foreach ($db->query('SELECT id, title, synthesis FROM topics') as $topic) {
        if (strlen((string)$topic['synthesis']) > 3200) {
            $over[] = ['id' => (int)$topic['id'], 'title' => (string)$topic['title']];
        }
    }
    $resolved = $db->query("SELECT id, summary FROM contradictions WHERE status = 'resolved'")->fetchAll(PDO::FETCH_ASSOC);
    return [
        'name' => $slug,
        'stage' => 'lint',
        'over_cap' => $over,
        'resolved' => $resolved,
        'message' => 'Call commit once. Do not call next again. {"action":"commit","name":"' . $slug . '","kind":"lint"}. The skill merges a duplicate title and leaves resolved contradictions in place. A long synthesis is queued to be shortened.',
    ];
}

function research_status_text(PDO $db, string $slug): string
{
    $view = research_status_view($db);
    $lines = ['Mission: ' . $view['title'], 'Question: ' . $view['question'], 'Slug: ' . $slug];
    if ($view['lines'] === []) {
        $lines[] = 'Hypotheses: none yet. The researcher commits kind reflect. The list argument is hypotheses. Each one is {"statement":"one to four words","status":"proposed","parent_id":0}. A root is a short title, not a sentence. At most three.';
    } else {
        $lines[] = 'Hypotheses:';
        foreach ($view['lines'] as $line) {
            $parent = (int)($line['parent_id'] ?? 0);
            $lines[] = '- #' . $line['id'] . ' parent ' . $parent . ' [' . $line['status'] . ' ' . $line['confidence'] . '] ' . research_clip((string)$line['statement'], 140);
            if (trim((string)($line['direction'] ?? '')) !== '') {
                $lines[] = '  direction: ' . research_clip((string)$line['direction'], 160);
            }
        }
    }
    $constraints = research_constraints($db);
    $lines[] = 'Tree: ' . $constraints['shape'];
    if ($constraints['lessons'] !== []) {
        $lines[] = 'Lessons, do not restate these:';
        foreach ($constraints['lessons'] as $lesson) {
            $text = trim((string)$lesson['insight']) !== '' ? (string)$lesson['insight'] : (string)$lesson['statement'];
            $lines[] = '- #' . $lesson['id'] . ' ' . $lesson['status'] . ': ' . $text;
        }
    }
    if ($constraints['findings'] !== []) {
        $lines[] = 'Findings, build on these:';
        foreach ($constraints['findings'] as $finding) {
            $text = trim((string)$finding['insight']) !== '' ? (string)$finding['insight'] : (string)$finding['statement'];
            $lines[] = '- #' . $finding['id'] . ' ' . $finding['status'] . ': ' . $text;
        }
    }
    $answers = research_answers(research_board_nodes($db));
    if ($answers === []) {
        $lines[] = 'Answers: none with high confidence yet.';
    } else {
        $lines[] = 'Answers, most probable first:';
        foreach ($answers as $answer) {
            $text = trim((string)$answer['insight']) !== '' ? (string)$answer['insight'] : (string)$answer['statement'];
            $lines[] = '- #' . $answer['id'] . ' ' . $answer['status'] . ' high: ' . $text;
        }
    }
    $lines[] = 'Open contradictions: ' . count($view['open_contradictions']);
    $lines[] = 'Queue: ingest ' . $view['ingest'] . ', reevaluate ' . $view['reevaluate'];
    $lines[] = 'Cycle: ' . $view['cycle'];
    if (trim((string)$view['scope']) !== '') {
        $lines[] = 'Requirements: ' . $view['scope'];
    }
    $lines[] = 'Switch: ' . (!empty($view['active']) ? 'on' : 'off');
    $lines[] = 'automatic';
    $designs = research_live_options($db);
    if ($designs !== []) {
        $lines[] = 'Suggested designs, still drafts:';
        foreach ($designs as $design) {
            $lines[] = '- ' . trim((string)($design['title'] ?? '')) . ': ' . trim((string)($design['fit'] ?? ''));
        }
    }
    $suggestions = research_suggestions_list($db);
    if ($suggestions !== []) {
        $lines[] = 'User suggestions:';
        foreach ($suggestions as $suggestion) {
            $lines[] = '- ' . $suggestion;
        }
    }
    if ((int)$view['needs_review'] > 0) {
        $lines[] = 'needs_review';
    }
    return implode("\n", $lines);
}

function research_status_view(PDO $db): array
{
    $meta = research_meta($db);
    $lines = $db->query('SELECT id, parent_id, statement, status, confidence, insight, direction, inherited, needs_review FROM hypotheses ORDER BY id')->fetchAll(PDO::FETCH_ASSOC);
    $open = $db->query("SELECT id, summary, claim_ids, chunk_ids, topic_id FROM contradictions WHERE status = 'open' ORDER BY id")->fetchAll(PDO::FETCH_ASSOC);
    $proposed = 0;
    $approved = 0;
    $testing = 0;
    $needs = 0;
    foreach ($lines as $line) {
        if ((string)$line['status'] === 'proposed') {
            $proposed++;
        }
        if ((string)$line['status'] === 'testing') {
            $testing++;
        }
        if (in_array((string)$line['status'], ['testing', 'supported', 'narrowed', 'refuted'], true)) {
            $approved++;
        }
        if ((int)$line['needs_review'] === 1) {
            $needs++;
        }
    }
    return [
        'title' => (string)$meta['title'],
        'question' => (string)$meta['question'],
        'scope' => (string)$meta['scope'],
        'cycle' => (int)$meta['cycle'],
        'lines' => $lines,
        'open_contradictions' => $open,
        'hypotheses' => count($lines),
        'proposed' => $proposed,
        'testing' => $testing,
        'approved' => $approved,
        'needs_review' => $needs,
        'active' => (int)($meta['active'] ?? 0) === 1,
        'auto' => true,
        'options_state' => (string)($meta['options_state'] ?? ''),
        'suggestions' => research_suggestions_list($db),
        'ingest' => research_count_where($db, "SELECT COUNT(*) FROM queue WHERE kind = 'ingest' AND status != 'done'"),
        'reevaluate' => research_count_where($db, "SELECT COUNT(*) FROM queue WHERE kind = 'reevaluate' AND status != 'done'"),
    ];
}

function research_slug_list(array $slugs): array
{
    if ($slugs === []) {
        return ['message' => 'No mission yet. Call mission with the question.'];
    }
    $missions = [];
    $on = '';
    foreach ($slugs as $slug) {
        $path = getcwd() . '/database/research-' . $slug . '.db';
        $flag = research_file_active($path);
        $title = research_file_title($path);
        $missions[] = ['name' => $slug, 'title' => $title !== '' ? $title : $slug, 'active' => $flag];
        if ($flag) {
            $on = $slug;
        }
    }
    $message = "Several missions. Pass name.\n- " . implode("\n- ", $slugs);
    if ($on !== '') {
        $message .= "\nOn: " . $on . '. Starting another pauses this one.';
    }
    return [
        'names' => $slugs,
        'missions' => $missions,
        'active' => $on,
        'message' => $message,
    ];
}

function research_slugs(): array
{
    $dir = getcwd() . '/database';
    if (!is_dir($dir)) {
        return [];
    }
    $out = [];
    foreach (scandir($dir) ?: [] as $name) {
        if (preg_match('/^research-([a-z0-9-]{1,40})\.db$/', $name, $match) === 1) {
            $out[] = $match[1];
        }
    }
    sort($out);
    return $out;
}

function research_slug_arg(array $args): string
{
    $name = strtolower(trim((string)($args['name'] ?? '')));
    if (str_contains($name, '/') || str_contains($name, '.')) {
        research_out(['message' => 'Pass name as the slug, such as uap-propulsion. Do not pass a filename.'], 1);
    }
    $name = preg_replace('/^research-/', '', $name) ?? $name;
    if (preg_match('/^[a-z0-9-]{1,40}$/', $name) !== 1) {
        research_out(['message' => 'Pass name as the slug, such as uap-propulsion. Do not pass a filename.'], 1);
    }
    return $name;
}

function research_slugify(string $title): string
{
    $slug = strtolower($title);
    $slug = preg_replace('/[^a-z0-9]+/', '-', $slug) ?? '';
    $slug = trim($slug, '-');
    if (strlen($slug) > 40) {
        $slug = rtrim(substr($slug, 0, 40), '-');
    }
    if ($slug === '' || preg_match('/^[a-z0-9-]{1,40}$/', $slug) !== 1) {
        research_out(['message' => 'The mission title needs a letter or a digit.'], 1);
    }
    return $slug;
}

function research_active(PDO $db, string $slug, array $args): void
{
    $on = $args['on'] ?? null;
    if (is_string($on)) {
        $on = strtolower(trim($on));
    }
    $flag = -1;
    if (in_array($on, [1, '1', true, 'true', 'on', 'yes'], true)) {
        $flag = 1;
    } elseif (in_array($on, [0, '0', false, 'false', 'off', 'no'], true)) {
        $flag = 0;
    }
    if ($flag < 0) {
        research_out(['message' => 'Pass on as 1 or 0.'], 1);
    }
    $path = research_db_path($slug);
    if ($flag === 1) {
        research_pause_others($path);
    }
    $db->prepare('UPDATE meta SET active = ? WHERE id = 1')->execute([$flag]);
    research_out([
        'name' => $slug,
        'active' => $flag === 1,
        'message' => $flag === 1
            ? 'Mission ' . $slug . ' is on. Every other research mission is paused. It keeps running until it is turned off.'
            : 'Mission ' . $slug . ' is off.',
    ]);
}

function research_auto(PDO $db, string $slug, array $args): void
{
    $on = $args['on'] ?? null;
    if (is_string($on)) {
        $on = strtolower(trim($on));
    }
    $flag = -1;
    if (in_array($on, [1, '1', true, 'true', 'on', 'yes'], true)) {
        $flag = 1;
    } elseif (in_array($on, [0, '0', false, 'false', 'off', 'no'], true)) {
        $flag = 0;
    }
    if ($flag < 0) {
        research_out(['message' => 'Pass on as 1 or 0.'], 1);
    }
    $db->prepare('UPDATE meta SET auto = ? WHERE id = 1')->execute([$flag]);
    if ($flag === 1) {
        research_auto_promote($db);
    }
    research_out([
        'name' => $slug,
        'auto' => $flag === 1,
        'message' => $flag === 1
            ? 'Mission ' . $slug . ' keeps its own ideas. A settled branch stops. The other branches keep going.'
            : 'Mission ' . $slug . ' waits for ideas to be kept or parked.',
    ]);
}

function research_auto_on(PDO $db): bool
{
    return true;
}

function research_auto_promote(PDO $db): void
{
    $rows = $db->query("SELECT id FROM hypotheses WHERE status = 'proposed'")->fetchAll(PDO::FETCH_ASSOC);
    if ($rows === []) {
        return;
    }
    $upd = $db->prepare("UPDATE hypotheses SET status = 'testing', needs_review = 0 WHERE id = ?");
    foreach ($rows as $row) {
        $upd->execute([(int)$row['id']]);
    }
    $meta = research_meta($db);
    $queued = research_count_where($db, "SELECT COUNT(*) FROM queue WHERE status != 'done'");
    if ((int)$meta['ingest_since_reflect'] === 0 && $queued === 0 && research_count($db, 'sources') === 0) {
        $db->prepare('UPDATE meta SET ingest_since_reflect = 1 WHERE id = 1')->execute();
    }
}

function research_auto_closed(PDO $db): bool
{
    if (!research_auto_on($db)) {
        return false;
    }
    $view = research_status_view($db);
    if ((int)$view['hypotheses'] < 1 || (int)$view['testing'] > 0 || (int)$view['proposed'] > 0) {
        return false;
    }
    if ((int)$view['ingest'] > 0 || (int)$view['reevaluate'] > 0) {
        return false;
    }
    foreach ($view['lines'] as $line) {
        if (in_array((string)$line['status'], ['supported', 'narrowed'], true)) {
            return true;
        }
    }
    return false;
}

function research_auto_conclude(PDO $db): bool
{
    if (!research_auto_on($db) || research_auto_closed($db)) {
        return false;
    }
    $view = research_status_view($db);
    if ((int)$view['testing'] > 0 || (int)$view['proposed'] > 0) {
        return false;
    }
    if ((int)$view['ingest'] > 0 || (int)$view['reevaluate'] > 0) {
        return false;
    }
    return (int)$view['hypotheses'] > 0;
}

function research_pause_others(string $keep): void
{
    $keepReal = realpath($keep) ?: $keep;
    $paths = glob(dirname(getcwd()) . '/*/database/research-*.db') ?: [];
    foreach ($paths as $path) {
        $real = realpath($path) ?: $path;
        if ($real === $keepReal) {
            continue;
        }
        try {
            $other = research_connect($path);
            research_ensure_active_column($other);
            $other->exec('UPDATE meta SET active = 0 WHERE id = 1');
        } catch (Throwable $e) {
            continue;
        }
    }
}

function research_ensure_active_column(PDO $db): void
{
    $have = [];
    foreach ($db->query('PRAGMA table_info(meta)') as $col) {
        $have[] = (string)$col['name'];
    }
    if (!in_array('active', $have, true)) {
        $db->exec('ALTER TABLE meta ADD COLUMN active INTEGER NOT NULL DEFAULT 0');
    }
}

function research_file_title(string $path): string
{
    if (!is_file($path)) {
        return '';
    }
    try {
        $db = research_connect($path);
        $have = [];
        foreach ($db->query('PRAGMA table_info(meta)') as $col) {
            $have[] = (string)$col['name'];
        }
        if (!in_array('title', $have, true)) {
            return '';
        }
        return trim((string)$db->query('SELECT title FROM meta WHERE id = 1')->fetchColumn());
    } catch (Throwable $e) {
        return '';
    }
}

function research_file_active(string $path): bool
{
    if (!is_file($path)) {
        return false;
    }
    try {
        $db = research_connect($path);
        $have = [];
        foreach ($db->query('PRAGMA table_info(meta)') as $col) {
            $have[] = (string)$col['name'];
        }
        if (!in_array('active', $have, true)) {
            return false;
        }
        return (int)$db->query('SELECT active FROM meta WHERE id = 1')->fetchColumn() === 1;
    } catch (Throwable $e) {
        return false;
    }
}

function research_db_path(string $slug): string
{
    return getcwd() . '/database/research-' . $slug . '.db';
}

function research_connect(string $path): PDO
{
    $db = new PDO('sqlite:' . $path, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    ]);
    $db->exec('PRAGMA foreign_keys = ON');
    $db->exec('PRAGMA busy_timeout = 5000');
    $db->query('PRAGMA journal_mode = WAL')->fetch();
    return $db;
}

function research_create_schema(PDO $db): void
{
    $db->exec('CREATE TABLE meta (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        schema_version INTEGER NOT NULL,
        title TEXT NOT NULL,
        question TEXT NOT NULL,
        scope TEXT NOT NULL DEFAULT \'\',
        cycle INTEGER NOT NULL DEFAULT 0,
        last_reflect_cycle INTEGER NOT NULL DEFAULT 0,
        last_lint_cycle INTEGER NOT NULL DEFAULT 0,
        ingest_since_reflect INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 0,
        auto INTEGER NOT NULL DEFAULT 0,
        options TEXT NOT NULL DEFAULT \'\',
        options_state TEXT NOT NULL DEFAULT \'\',
        options_note TEXT NOT NULL DEFAULT \'\',
        options_cycle INTEGER NOT NULL DEFAULT 0,
        suggestions TEXT NOT NULL DEFAULT \'\'
    )');
    $db->exec("CREATE TABLE sources (
        id INTEGER PRIMARY KEY,
        title TEXT NOT NULL,
        year TEXT NOT NULL DEFAULT '',
        authors TEXT NOT NULL DEFAULT '',
        path TEXT NOT NULL DEFAULT '',
        url TEXT NOT NULL DEFAULT '',
        kind TEXT NOT NULL DEFAULT 'file',
        status TEXT NOT NULL DEFAULT 'queued',
        skip_reason TEXT NOT NULL DEFAULT '',
        dedupe TEXT NOT NULL UNIQUE
    )");
    $db->exec("CREATE TABLE chunks (
        id INTEGER PRIMARY KEY,
        source_id INTEGER NOT NULL,
        section TEXT NOT NULL DEFAULT '',
        text TEXT NOT NULL,
        position INTEGER NOT NULL
    )");
    $db->exec("CREATE TABLE topics (
        id INTEGER PRIMARY KEY,
        title TEXT NOT NULL,
        title_key TEXT NOT NULL UNIQUE,
        synthesis TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'active',
        updated_cycle INTEGER NOT NULL DEFAULT 0
    )");
    $db->exec("CREATE TABLE claims (
        id INTEGER PRIMARY KEY,
        text TEXT NOT NULL,
        norm TEXT NOT NULL,
        status TEXT NOT NULL,
        topic_id INTEGER,
        chunk_ids TEXT NOT NULL DEFAULT '',
        superseded_by TEXT NOT NULL DEFAULT '',
        cycle INTEGER NOT NULL
    )");
    $db->exec("CREATE TABLE hypotheses (
        id INTEGER PRIMARY KEY,
        statement TEXT NOT NULL,
        status TEXT NOT NULL,
        confidence TEXT NOT NULL DEFAULT 'low',
        claim_ids TEXT NOT NULL DEFAULT '',
        falsification TEXT NOT NULL DEFAULT '',
        needs_review INTEGER NOT NULL DEFAULT 0,
        parent_id INTEGER NOT NULL DEFAULT 0,
        insight TEXT NOT NULL DEFAULT '',
        direction TEXT NOT NULL DEFAULT '',
        inherited TEXT NOT NULL DEFAULT ''
    )");
    $db->exec("CREATE TABLE contradictions (
        id INTEGER PRIMARY KEY,
        summary TEXT NOT NULL,
        claim_ids TEXT NOT NULL DEFAULT '',
        chunk_ids TEXT NOT NULL DEFAULT '',
        settle_note TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'open',
        topic_id INTEGER
    )");
    $db->exec("CREATE TABLE deltas (
        id INTEGER PRIMARY KEY,
        chunk_id INTEGER NOT NULL,
        kind TEXT NOT NULL,
        claim_ids TEXT NOT NULL DEFAULT '',
        cycle INTEGER NOT NULL,
        note TEXT NOT NULL DEFAULT ''
    )");
    $db->exec("CREATE TABLE queue (
        id INTEGER PRIMARY KEY,
        kind TEXT NOT NULL,
        priority INTEGER NOT NULL,
        payload TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'queued',
        leased_at TEXT,
        ref TEXT NOT NULL
    )");
    $db->exec('CREATE INDEX idx_queue_status ON queue(status, priority, id)');
    $db->exec('CREATE INDEX idx_claims_norm ON claims(norm)');
}

function research_open_direction(PDO $db): ?array
{
    $index = research_hypothesis_index($db);
    $rows = $db->query("SELECT * FROM hypotheses WHERE direction != '' AND status IN ('testing', 'supported', 'narrowed', 'refuted') ORDER BY id")->fetchAll(PDO::FETCH_ASSOC);
    foreach ($rows as $row) {
        if (research_ancestor_parked($index, (int)$row['id']) > 0) {
            continue;
        }
        $child = research_one($db, "SELECT id FROM hypotheses WHERE parent_id = ? AND status = 'proposed'", [(int)$row['id']]);
        if (!$child) {
            return $row;
        }
    }
    return null;
}

function research_direction_packet(PDO $db, string $slug, array $row): array
{
    $view = research_status_view($db);
    return [
        'name' => $slug,
        'stage' => 'reflect',
        'phase' => 'ideate',
        'parent_id' => (int)$row['id'],
        'direction' => (string)$row['direction'],
        'hypotheses' => research_tree_lines($view['lines']),
        'constraints' => research_constraints($db),
        'priors' => research_priors($db, (int)$row['id']),
        'contradictions' => $view['open_contradictions'],
        'message' => 'Operator direction on hypothesis #' . (int)$row['id'] . ': ' . $row['direction'] . '. That note is where to look, not evidence. ' . research_ideate_message((int)$row['id']),
    ];
}

function research_migrate(PDO $db): void
{
    $tables = [];
    foreach ($db->query("SELECT name FROM sqlite_master WHERE type = 'table'") as $row) {
        $tables[] = (string)$row['name'];
    }
    if (!in_array('hypotheses', $tables, true) || !in_array('meta', $tables, true)) {
        return;
    }
    $have = [];
    foreach ($db->query('PRAGMA table_info(hypotheses)') as $col) {
        $have[] = (string)$col['name'];
    }
    $add = [
        'parent_id' => 'INTEGER NOT NULL DEFAULT 0',
        'insight' => "TEXT NOT NULL DEFAULT ''",
        'direction' => "TEXT NOT NULL DEFAULT ''",
        'inherited' => "TEXT NOT NULL DEFAULT ''",
    ];
    $changed = false;
    foreach ($add as $name => $ddl) {
        if (!in_array($name, $have, true)) {
            $db->exec('ALTER TABLE hypotheses ADD COLUMN ' . $name . ' ' . $ddl);
            $changed = true;
        }
    }
    $metaHave = [];
    foreach ($db->query('PRAGMA table_info(meta)') as $col) {
        $metaHave[] = (string)$col['name'];
    }
    if (!in_array('active', $metaHave, true)) {
        $db->exec('ALTER TABLE meta ADD COLUMN active INTEGER NOT NULL DEFAULT 0');
        $changed = true;
    }
    if (!in_array('auto', $metaHave, true)) {
        $db->exec('ALTER TABLE meta ADD COLUMN auto INTEGER NOT NULL DEFAULT 0');
        $changed = true;
    }
    if (!in_array('options', $metaHave, true)) {
        $db->exec("ALTER TABLE meta ADD COLUMN options TEXT NOT NULL DEFAULT ''");
        $changed = true;
    }
    if (!in_array('options_state', $metaHave, true)) {
        $db->exec("ALTER TABLE meta ADD COLUMN options_state TEXT NOT NULL DEFAULT ''");
        $changed = true;
    }
    if (!in_array('options_note', $metaHave, true)) {
        $db->exec("ALTER TABLE meta ADD COLUMN options_note TEXT NOT NULL DEFAULT ''");
        $changed = true;
    }
    if (!in_array('options_cycle', $metaHave, true)) {
        $db->exec('ALTER TABLE meta ADD COLUMN options_cycle INTEGER NOT NULL DEFAULT 0');
        $changed = true;
    }
    if (!in_array('suggestions', $metaHave, true)) {
        $db->exec("ALTER TABLE meta ADD COLUMN suggestions TEXT NOT NULL DEFAULT ''");
        $changed = true;
    }
    $state = strtolower(trim((string)$db->query('SELECT options_state FROM meta WHERE id = 1')->fetchColumn()));
    if ($state === 'proposed' || $state === 'accepted') {
        $db->exec("UPDATE meta SET options_state = 'draft' WHERE id = 1");
        $changed = true;
    }
    $version = (int)$db->query('SELECT schema_version FROM meta WHERE id = 1')->fetchColumn();
    if ($version > 0 && $version < RESEARCH_SCHEMA) {
        $db->prepare('UPDATE meta SET schema_version = ? WHERE id = 1')->execute([RESEARCH_SCHEMA]);
        $changed = true;
    }
    if ($changed) {
        research_propagate($db);
    }
}

function research_read(PDO $db, string $slug, array $args): void
{
    $chunkId = (int)($args['chunk_id'] ?? 0);
    if ($chunkId > 0) {
        $chunk = research_one($db, 'SELECT c.id, c.section, c.text, c.source_id, s.title AS source_title, s.year AS source_year FROM chunks c JOIN sources s ON s.id = c.source_id WHERE c.id = ?', [$chunkId]);
        if (!$chunk) {
            research_out(['message' => 'No chunk #' . $chunkId . '.'], 1);
        }
        $text = (string)$chunk['text'];
        if (strlen($text) > 4000) {
            $text = substr($text, 0, 4000);
        }
        research_out([
            'name' => $slug,
            'chunk_id' => $chunkId,
            'source_id' => (int)$chunk['source_id'],
            'source_title' => (string)$chunk['source_title'],
            'year' => (string)$chunk['source_year'],
            'section' => (string)$chunk['section'],
            'text' => $text,
        ]);
    }
    $sourceId = (int)($args['source_id'] ?? 0);
    if ($sourceId > 0) {
        $source = research_one($db, 'SELECT id, title, year, authors, url, status FROM sources WHERE id = ?', [$sourceId]);
        if (!$source) {
            research_out(['message' => 'No source #' . $sourceId . '.'], 1);
        }
        $chunks = $db->prepare('SELECT id, section, text FROM chunks WHERE source_id = ? ORDER BY position, id');
        $chunks->execute([$sourceId]);
        $rows = [];
        foreach ($chunks->fetchAll(PDO::FETCH_ASSOC) as $row) {
            if (count($rows) >= 6) {
                break;
            }
            $text = (string)$row['text'];
            if (strlen($text) > 1200) {
                $text = substr($text, 0, 1200);
            }
            $rows[] = ['id' => (int)$row['id'], 'section' => (string)$row['section'], 'text' => $text];
        }
        research_out([
            'name' => $slug,
            'source' => [
                'id' => (int)$source['id'],
                'title' => (string)$source['title'],
                'year' => (string)$source['year'],
                'authors' => (string)$source['authors'],
                'url' => (string)$source['url'],
                'status' => (string)$source['status'],
            ],
            'chunks' => $rows,
            'message' => 'Source #' . $sourceId . '. Pass chunk_id to read one page.',
        ]);
    }
    $sources = [];
    foreach ($db->query('SELECT id, title, year, status FROM sources ORDER BY id') as $row) {
        if (count($sources) >= 40) {
            break;
        }
        $sources[] = [
            'id' => (int)$row['id'],
            'title' => (string)$row['title'],
            'year' => (string)$row['year'],
            'status' => (string)$row['status'],
        ];
    }
    research_out([
        'name' => $slug,
        'message' => research_status_text($db, $slug),
        'sources' => $sources,
    ]);
}

function research_board(PDO $db, string $slug): array
{
    $view = research_status_view($db);
    $claims = [];
    foreach ($db->query('SELECT id, text, status FROM claims') as $claim) {
        $claims[(int)$claim['id']] = [
            'id' => (int)$claim['id'],
            'text' => (string)$claim['text'],
            'status' => (string)$claim['status'],
        ];
    }
    $rows = $db->query('SELECT id, parent_id, statement, status, confidence, claim_ids, falsification, needs_review, insight, direction, inherited FROM hypotheses ORDER BY id')->fetchAll(PDO::FETCH_ASSOC);
    $nodes = [];
    foreach ($rows as $row) {
        $linked = [];
        foreach (explode(',', (string)$row['claim_ids']) as $claimId) {
            $claimId = (int)$claimId;
            if ($claimId > 0 && isset($claims[$claimId])) {
                $linked[] = $claims[$claimId];
            }
        }
        $nodes[(int)$row['id']] = [
            'id' => (int)$row['id'],
            'parent_id' => (int)$row['parent_id'],
            'statement' => (string)$row['statement'],
            'status' => (string)$row['status'],
            'confidence' => (string)$row['confidence'],
            'falsification' => (string)$row['falsification'],
            'needs_review' => (int)$row['needs_review'] === 1,
            'insight' => (string)$row['insight'],
            'direction' => (string)$row['direction'],
            'inherited' => (string)$row['inherited'],
            'claims' => $linked,
            'children' => [],
        ];
    }
    $childrenOf = [];
    $roots = [];
    foreach ($nodes as $id => $node) {
        $parentId = $node['parent_id'];
        if ($parentId > 0 && isset($nodes[$parentId]) && $parentId !== $id) {
            $childrenOf[$parentId][] = $id;
            continue;
        }
        $roots[] = $id;
    }
    $build = static function (int $id) use (&$build, $nodes, $childrenOf): array {
        $node = $nodes[$id];
        $node['children'] = [];
        foreach ($childrenOf[$id] ?? [] as $childId) {
            $node['children'][] = $build($childId);
        }
        return $node;
    };
    $tree = [];
    foreach ($roots as $id) {
        $tree[] = $build($id);
    }
    $best = research_best($nodes);
    $directed = research_open_direction($db);
    $settledReview = 0;
    foreach ($view['lines'] as $line) {
        if ((int)$line['needs_review'] === 1 && (string)$line['status'] !== 'proposed') {
            $settledReview++;
        }
    }
    $auto = true;
    $optionsState = research_live_options($db) === [] ? '' : 'draft';
    $closed = false;
    $waiting = false;
    $pendingReflect = (int)research_meta($db)['ingest_since_reflect'] > 0 || research_search_due($db);
    $idle = false;
    if (!empty($view['active']) && (int)$view['hypotheses'] > 0 && (int)$view['testing'] === 0 && (int)$view['proposed'] === 0 && (int)$view['ingest'] === 0 && (int)$view['reevaluate'] === 0 && research_live_options($db) === [] && research_suggestions_list($db) === [] && !$pendingReflect && !research_auto_conclude($db) && !research_options_due($db)) {
        $idle = true;
    }
    if (research_suggestions_list($db) !== [] || research_improve_due($db) || research_options_due($db)) {
        $idle = false;
    }
    $backpropagated = false;
    foreach ($nodes as $node) {
        if (trim((string)$node['inherited']) !== '') {
            $backpropagated = true;
            break;
        }
    }
    return [
        'name' => $slug,
        'title' => $view['title'],
        'question' => $view['question'],
        'scope' => $view['scope'],
        'cycle' => $view['cycle'],
        'phase' => research_phase($view, $directed),
        'backpropagated' => $backpropagated,
        'ingest' => $view['ingest'],
        'reevaluate' => $view['reevaluate'],
        'proposed' => $view['proposed'],
        'testing' => $view['testing'],
        'needs_review' => $view['needs_review'],
        'active' => !empty($view['active']),
        'auto' => $auto,
        'solution' => $closed,
        'waiting' => $waiting,
        'idle' => $idle,
        'options_state' => $optionsState,
        'options' => research_live_options($db),
        'options_note' => (string)(research_meta($db)['options_note'] ?? ''),
        'options_snapshot' => research_options_snapshot($nodes),
        'suggestions' => research_suggestions_list($db),
        'direction' => $directed ? ['id' => (int)$directed['id'], 'text' => (string)$directed['direction']] : null,
        'constraints' => research_constraints($db),
        'best' => $best,
        'answers' => research_answers($nodes),
        'tree' => $tree,
        'message' => research_status_text($db, $slug),
    ];
}

function research_phase(array $view, ?array $directed): string
{
    if ((int)$view['hypotheses'] === 0) {
        return 'ideate';
    }
    if ((int)$view['proposed'] > 0 && (int)$view['testing'] === 0) {
        return 'select';
    }
    if ((int)$view['needs_review'] > 0) {
        return 'decide';
    }
    if ($directed !== null) {
        return 'ideate';
    }
    if ((int)$view['ingest'] > 0 || (int)$view['reevaluate'] > 0) {
        return 'test';
    }
    return 'observe';
}

function research_options_packet(PDO $db, string $slug): array
{
    $meta = research_meta($db);
    return [
        'name' => $slug,
        'stage' => 'options',
        'question' => (string)$meta['question'],
        'scope' => (string)$meta['scope'],
        'hypotheses' => research_tree_lines(research_status_view($db)['lines']),
        'constraints' => research_constraints($db),
        'options' => research_live_options($db),
        'message' => 'The brief can be answered. Call commit once with kind options. Each item is a suggested solution or design under the current goal and requirements. Write title and fit in plain language. Pass title, fit, cost, and uncertain. These stay drafts. Do not add a hypothesis. Then stop. {"action":"commit","name":"' . $slug . '","kind":"options","options":[{"title":"one design","fit":"how it meets the brief","cost":"what it needs","uncertain":"what is still open"}]}',
    ];
}

function research_improve_packet(PDO $db, string $slug): array
{
    $meta = research_meta($db);
    return [
        'name' => $slug,
        'stage' => 'improve',
        'question' => (string)$meta['question'],
        'scope' => (string)$meta['scope'],
        'hypotheses' => research_tree_lines(research_status_view($db)['lines']),
        'constraints' => research_constraints($db),
        'options' => research_live_options($db),
        'message' => 'The suggested designs are still drafts. Call commit once. Add up to five falsification queries for what is still uncertain, or a child idea if a design gap needs checking. If you only add queries, pass hypotheses as an empty list. Do not treat the designs as final. Then stop. {"action":"commit","name":"' . $slug . '","kind":"reflect","hypotheses":[],"queries":["one plain search"]}',
    ];
}

function research_suggest(PDO $db, string $slug, array $args): void
{
    $text = trim((string)($args['text'] ?? $args['suggestion'] ?? $args['note'] ?? $args['message'] ?? ''));
    if ($text === '') {
        research_out(['message' => 'Pass text with the suggestion.'], 1);
    }
    if (strlen($text) > 1000) {
        research_out(['message' => 'Shorten the suggestion.'], 1);
    }
    $list = research_suggestions_list($db);
    $list[] = $text;
    if (count($list) > 20) {
        $list = array_slice($list, -20);
    }
    $db->prepare('UPDATE meta SET suggestions = ? WHERE id = 1')
        ->execute([json_encode($list, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)]);
    research_out([
        'name' => $slug,
        'suggestions' => $list,
        'message' => 'Suggestion saved. The next research pass can use it.',
        'view' => research_status_view($db),
    ]);
}

function research_conclude_packet(PDO $db, string $slug): array
{
    $view = research_status_view($db);
    $open = [];
    foreach ($view['lines'] as $line) {
        if ((string)$line['status'] === 'testing') {
            $open[] = (int)$line['id'];
        }
    }
    if ($open === []) {
        foreach ($view['lines'] as $line) {
            if (in_array((string)$line['status'], ['parked', 'refuted'], true)) {
                $open[] = (int)$line['id'];
            }
        }
    }
    $which = $open === [] ? 'an existing idea' : ('one of #' . implode(', #', array_slice($open, 0, 12)));
    return [
        'name' => $slug,
        'stage' => 'conclude',
        'hypotheses' => research_tree_lines($view['lines']),
        'constraints' => research_constraints($db),
        'open_ids' => $open,
        'message' => 'No branch is still testing. Commit kind reflect on the existing ideas. Set ' . $which . ' to supported or narrowed. Pass its id and insight. Set confidence to high when that conclusion is an answer. Use moderate when it holds but is not yet an answer. Omit statement to keep its wording. Do not change any other idea. Do not add a new hypothesis. Then stop.',
    ];
}

function research_board_nodes(PDO $db): array
{
    $rows = $db->query('SELECT id, parent_id, statement, status, confidence, insight, claim_ids FROM hypotheses ORDER BY id')->fetchAll(PDO::FETCH_ASSOC);
    $nodes = [];
    foreach ($rows as $row) {
        $nodes[(int)$row['id']] = $row;
    }
    return $nodes;
}

function research_ideate_message(int $parentId): string
{
    return 'Judge hypothesis #' . $parentId . ' first. Settle it if the evidence is enough. Add falsification queries if it still needs checking. Propose a child under #' . $parentId . ' only when that idea is not sufficient. At most three children. Each item is {"statement":"one full sentence","status":"proposed","parent_id":' . $parentId . '}. A child is one full sentence, not a short title. The one-to-four-word title is only for the first roots. A child refines, corrects, or extends that parent. It is a claim a source can check, not a repeat of the parent or of a sibling. If you add a child, also add falsification queries. Leave every other testing branch as testing. Read constraints.lessons. Do not restate a refuted or parked lesson. To revisit one, put counter #<id> in falsification. Then stop. Do not ingest.';
}

function research_hypothesis_index(PDO $db): array
{
    $byId = [];
    foreach ($db->query('SELECT id, parent_id, status FROM hypotheses') as $row) {
        $byId[(int)$row['id']] = $row;
    }
    return $byId;
}

function research_ancestor_parked(array $byId, int $id): int
{
    $cursor = isset($byId[$id]) ? (int)$byId[$id]['parent_id'] : 0;
    $guard = 0;
    while ($cursor > 0 && isset($byId[$cursor]) && $guard < 40) {
        if (in_array((string)$byId[$cursor]['status'], ['parked', 'refuted'], true)) {
            return $cursor;
        }
        $cursor = (int)$byId[$cursor]['parent_id'];
        $guard++;
    }
    return 0;
}

function research_quiesce_parked(PDO $db): void
{
    $byId = research_hypothesis_index($db);
    $park = $db->prepare("UPDATE hypotheses SET status = 'parked', needs_review = 0, direction = '' WHERE id = ?");
    foreach ($byId as $id => $row) {
        if (!in_array((string)$row['status'], ['proposed', 'testing'], true)) {
            continue;
        }
        if (research_ancestor_parked($byId, (int)$id) > 0) {
            $park->execute([(int)$id]);
        }
    }
}

function research_park_descendants(PDO $db, int $id): int
{
    $rows = $db->query('SELECT id, parent_id, status FROM hypotheses')->fetchAll(PDO::FETCH_ASSOC);
    $childrenOf = [];
    foreach ($rows as $row) {
        $childrenOf[(int)$row['parent_id']][] = $row;
    }
    $closed = 0;
    $walk = static function (int $parentId) use (&$walk, $childrenOf, $db, &$closed): void {
        foreach ($childrenOf[$parentId] ?? [] as $child) {
            $childId = (int)$child['id'];
            if ((string)$child['status'] !== 'parked') {
                $db->prepare("UPDATE hypotheses SET status = 'parked', needs_review = 0, direction = '' WHERE id = ?")->execute([$childId]);
                $closed++;
            }
            $walk($childId);
        }
    };
    $walk($id);
    return $closed;
}

function research_park_branch(PDO $db, int $id): int
{
    $rows = $db->query('SELECT id, parent_id, status FROM hypotheses')->fetchAll(PDO::FETCH_ASSOC);
    $childrenOf = [];
    foreach ($rows as $row) {
        $childrenOf[(int)$row['parent_id']][] = $row;
    }
    $closed = 0;
    $walk = static function (int $parentId) use (&$walk, $childrenOf, $db, &$closed): void {
        foreach ($childrenOf[$parentId] ?? [] as $child) {
            $childId = (int)$child['id'];
            if (in_array((string)$child['status'], ['proposed', 'testing'], true)) {
                $db->prepare("UPDATE hypotheses SET status = 'parked', needs_review = 0, direction = '' WHERE id = ?")->execute([$childId]);
                $closed++;
            }
            $walk($childId);
        }
    };
    $walk($id);
    return $closed;
}

function research_propagate(PDO $db): void
{
    $rows = $db->query('SELECT id, parent_id, status, insight FROM hypotheses ORDER BY id')->fetchAll(PDO::FETCH_ASSOC);
    if ($rows === []) {
        return;
    }
    $byId = [];
    $childrenOf = [];
    foreach ($rows as $row) {
        $id = (int)$row['id'];
        $byId[$id] = $row;
        $childrenOf[(int)$row['parent_id']][] = $id;
    }
    $memo = [];
    $rollup = static function (int $id) use (&$rollup, &$memo, $childrenOf, $byId): string {
        if (isset($memo[$id])) {
            return $memo[$id];
        }
        $parts = [];
        foreach ($childrenOf[$id] ?? [] as $childId) {
            $child = $byId[$childId];
            $own = trim((string)$child['insight']);
            $below = $rollup($childId);
            $bits = [];
            if ($own !== '') {
                $bits[] = $own;
            }
            if ($below !== '') {
                $bits[] = $below;
            }
            $text = implode(' ', $bits);
            if ($text === '') {
                continue;
            }
            $text = research_clip($text, 180);
            $parts[] = '#' . $childId . ' ' . $child['status'] . ': ' . $text;
        }
        $joined = research_clip(implode(' ', $parts), 500);
        $memo[$id] = $joined;
        return $joined;
    };
    $update = $db->prepare('UPDATE hypotheses SET inherited = ? WHERE id = ?');
    foreach (array_keys($byId) as $id) {
        $update->execute([$rollup($id), $id]);
    }
}

function research_constraints(PDO $db): array
{
    $rows = $db->query('SELECT id, parent_id, statement, status, insight FROM hypotheses ORDER BY id')->fetchAll(PDO::FETCH_ASSOC);
    $children = [];
    $byId = [];
    foreach ($rows as $row) {
        $id = (int)$row['id'];
        $byId[$id] = $row;
        $children[(int)$row['parent_id']][] = $id;
    }
    $depthOf = [];
    $walk = static function (int $id, int $depth) use (&$walk, &$depthOf, $children): void {
        $depthOf[$id] = $depth;
        foreach ($children[$id] ?? [] as $childId) {
            $walk($childId, $depth + 1);
        }
    };
    foreach ($children[0] ?? [] as $rootId) {
        $walk($rootId, 0);
    }
    $shapeCounts = [];
    $lessons = [];
    $findings = [];
    $frontier = [];
    foreach ($byId as $id => $row) {
        $status = (string)$row['status'];
        $depth = $depthOf[$id] ?? 0;
        if (!isset($shapeCounts[$depth])) {
            $shapeCounts[$depth] = [];
        }
        $shapeCounts[$depth][$status] = ($shapeCounts[$depth][$status] ?? 0) + 1;
        $item = [
            'id' => $id,
            'parent_id' => (int)$row['parent_id'],
            'status' => $status,
            'statement' => research_clip((string)$row['statement'], 160),
            'insight' => research_clip((string)$row['insight'], 200),
        ];
        if (in_array($status, ['refuted', 'parked'], true)) {
            $lessons[] = $item;
        } elseif (in_array($status, ['supported', 'narrowed'], true)) {
            $findings[] = $item;
        } elseif ($status === 'proposed') {
            $frontier[] = $item;
        }
    }
    $parts = [];
    ksort($shapeCounts);
    foreach ($shapeCounts as $depth => $counts) {
        $bits = [];
        foreach ($counts as $status => $count) {
            $bits[] = $count . ' ' . $status;
        }
        $parts[] = 'depth ' . $depth . ': ' . implode(', ', $bits);
    }
    return [
        'shape' => $parts === [] ? 'empty' : implode(' | ', $parts),
        'lessons' => array_slice($lessons, -8),
        'findings' => array_slice($findings, -8),
        'frontier' => array_slice($frontier, 0, 8),
    ];
}

function research_priors(PDO $db, int $id): array
{
    $rows = $db->query('SELECT id, parent_id, statement, status, insight, inherited, direction FROM hypotheses')->fetchAll(PDO::FETCH_ASSOC);
    $byId = [];
    foreach ($rows as $row) {
        $byId[(int)$row['id']] = $row;
    }
    $out = [];
    $cursor = $id;
    $guard = 0;
    while ($cursor > 0 && isset($byId[$cursor]) && $guard < 40) {
        $row = $byId[$cursor];
        $out[] = [
            'id' => (int)$row['id'],
            'status' => (string)$row['status'],
            'statement' => research_clip((string)$row['statement'], 160),
            'insight' => research_clip((string)$row['insight'], 200),
            'inherited' => research_clip((string)$row['inherited'], 240),
            'direction' => research_clip((string)$row['direction'], 200),
        ];
        $cursor = (int)$row['parent_id'];
        $guard++;
    }
    return array_reverse($out);
}

function research_lesson_clash(PDO $db, string $statement, string $falsification, int $parentId): void
{
    $words = research_words($statement);
    $norm = strtolower(trim(preg_replace('/\s+/', ' ', $statement) ?? $statement));
    $rows = $db->query('SELECT id, parent_id, statement, status FROM hypotheses')->fetchAll(PDO::FETCH_ASSOC);
    foreach ($rows as $row) {
        $id = (int)$row['id'];
        $status = (string)$row['status'];
        $theirs = strtolower(trim(preg_replace('/\s+/', ' ', (string)$row['statement']) ?? ''));
        $same = $theirs === $norm;
        $theirWords = research_words((string)$row['statement']);
        $shared = count(array_intersect($words, $theirWords));
        $base = min(count($words), count($theirWords));
        $close = $same || ($shared >= 4 && $base > 0 && ($shared / $base) >= 0.75);
        if (!$close) {
            continue;
        }
        if (in_array($status, ['refuted', 'parked'], true)) {
            if (!$same && preg_match('/\bcounter\s*#?' . $id . '\b/i', $falsification) === 1) {
                continue;
            }
            throw new InvalidArgumentException('This restates hypothesis #' . $id . ', which is ' . $status . '. Propose a different mechanism, or put counter #' . $id . ' in falsification.');
        }
        if ($id === $parentId) {
            throw new InvalidArgumentException('A child has to refine hypothesis #' . $id . ', not repeat it.');
        }
        $sameParent = ($parentId > 0 && (int)$row['parent_id'] === $parentId) || ($parentId === 0 && (int)$row['parent_id'] === 0);
        if ($sameParent) {
            throw new InvalidArgumentException('Hypothesis #' . $id . ' is already a sibling on that branch. Propose a different mechanism.');
        }
        if (in_array($status, ['supported', 'narrowed'], true)) {
            throw new InvalidArgumentException('This restates finding #' . $id . '. Build on it as a parent, or propose a different mechanism.');
        }
    }
}

function research_clip(string $text, int $max): string
{
    $text = trim($text);
    if (strlen($text) <= $max) {
        return $text;
    }
    return substr($text, 0, $max - 3) . '...';
}

function research_claim_count(array $node): int
{
    if (isset($node['claims']) && is_array($node['claims'])) {
        return count($node['claims']);
    }
    $count = 0;
    foreach (explode(',', (string)($node['claim_ids'] ?? '')) as $claimId) {
        if ((int)$claimId > 0) {
            $count++;
        }
    }
    return $count;
}

function research_answers(array $nodes): array
{
    $cands = [];
    foreach ($nodes as $node) {
        if (!in_array((string)$node['status'], ['supported', 'narrowed'], true)) {
            continue;
        }
        if ((string)$node['confidence'] !== 'high') {
            continue;
        }
        $cands[] = $node;
    }
    usort($cands, static function (array $a, array $b): int {
        $supported = ((string)$b['status'] === 'supported' ? 1 : 0) <=> ((string)$a['status'] === 'supported' ? 1 : 0);
        if ($supported !== 0) {
            return $supported;
        }
        $claims = research_claim_count($b) <=> research_claim_count($a);
        if ($claims !== 0) {
            return $claims;
        }
        return (int)$b['id'] <=> (int)$a['id'];
    });
    $answers = [];
    foreach ($cands as $node) {
        $answers[] = [
            'id' => (int)$node['id'],
            'statement' => (string)$node['statement'],
            'insight' => (string)($node['insight'] ?? ''),
            'status' => (string)$node['status'],
            'confidence' => 'high',
        ];
    }
    return $answers;
}

function research_best(array $nodes): ?array
{
    $answers = research_answers($nodes);
    if ($answers === []) {
        return null;
    }
    $node = $nodes[$answers[0]['id']] ?? null;
    if (!is_array($node)) {
        return null;
    }
    $chain = [];
    $guard = 0;
    $cursor = $node;
    while ($guard < 40) {
        $chain[] = [
            'id' => $cursor['id'],
            'statement' => $cursor['statement'],
            'insight' => $cursor['insight'],
            'status' => $cursor['status'],
        ];
        $parentId = (int)$cursor['parent_id'];
        if ($parentId <= 0 || !isset($nodes[$parentId])) {
            break;
        }
        $cursor = $nodes[$parentId];
        $guard++;
    }
    $chain = array_reverse($chain);
    return [
        'id' => $node['id'],
        'statement' => $node['statement'],
        'confidence' => $node['confidence'],
        'insight' => $node['insight'],
        'status' => $node['status'],
        'chain' => $chain,
    ];
}

function research_assert_schema(PDO $db): void
{
    $tables = [];
    foreach ($db->query("SELECT name FROM sqlite_master WHERE type = 'table'") as $row) {
        $name = (string)$row['name'];
        if (str_starts_with($name, 'sqlite_')) {
            continue;
        }
        $tables[] = $name;
    }
    foreach ($tables as $name) {
        if (!isset(RESEARCH_TABLES[$name])) {
            research_out(['message' => 'research database schema does not match. Unexpected table ' . $name . '. It was not changed.'], 1);
        }
    }
    foreach (RESEARCH_TABLES as $name => $columns) {
        if (!in_array($name, $tables, true)) {
            research_out(['message' => 'research database schema does not match. Missing table ' . $name . '. It was not changed.'], 1);
        }
        $have = [];
        $info = $db->query('PRAGMA table_info(' . $name . ')');
        foreach ($info as $col) {
            $have[] = (string)$col['name'];
        }
        $extra = array_values(array_diff($have, $columns));
        $missing = array_values(array_diff($columns, $have));
        if ($extra !== []) {
            research_out(['message' => 'research database schema does not match. Unexpected column ' . $extra[0] . ' on ' . $name . '. It was not dropped.'], 1);
        }
        if ($missing !== []) {
            research_out(['message' => 'research database schema does not match. Missing column ' . $missing[0] . ' on ' . $name . '. It was not changed.'], 1);
        }
    }
    $version = (int)$db->query('SELECT schema_version FROM meta WHERE id = 1')->fetchColumn();
    if ($version !== RESEARCH_SCHEMA) {
        research_out(['message' => 'research database schema version does not match. It was not changed.'], 1);
    }
}

function research_meta(PDO $db): array
{
    $row = research_one($db, 'SELECT * FROM meta WHERE id = 1', []);
    if (!$row) {
        research_out(['message' => 'The mission row is missing. The database was not changed.'], 1);
    }
    return $row;
}

function research_one(PDO $db, string $sql, array $params): ?array
{
    $stmt = $db->prepare($sql);
    $stmt->execute($params);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    return $row ?: null;
}

function research_count(PDO $db, string $table): int
{
    if (!isset(RESEARCH_TABLES[$table])) {
        return 0;
    }
    return (int)$db->query('SELECT COUNT(*) FROM ' . $table)->fetchColumn();
}

function research_count_where(PDO $db, string $sql): int
{
    return (int)$db->query($sql)->fetchColumn();
}

function research_enqueue(PDO $db, string $kind, int $priority, array $payload, string $ref): void
{
    $stmt = $db->prepare("SELECT id FROM queue WHERE ref = ? AND status != 'done'");
    $stmt->execute([$ref]);
    if ($stmt->fetch()) {
        return;
    }
    $insert = $db->prepare('INSERT INTO queue (kind, priority, payload, status, ref) VALUES (?, ?, ?, ?, ?)');
    $insert->execute([$kind, $priority, json_encode($payload, JSON_UNESCAPED_UNICODE), 'queued', $ref]);
}

function research_reclaim(PDO $db): void
{
    $db->exec("UPDATE queue SET status = 'queued', leased_at = NULL WHERE status = 'leased' AND leased_at IS NOT NULL AND leased_at <= datetime('now', '-20 minutes')");
}

function research_queue_row(PDO $db, string $kind): ?array
{
    return research_one($db, "SELECT * FROM queue WHERE kind = ? AND status = 'queued' ORDER BY priority, id LIMIT 1", [$kind]);
}

function research_lease(PDO $db, int $id): void
{
    $db->prepare("UPDATE queue SET status = 'leased', leased_at = datetime('now') WHERE id = ?")->execute([$id]);
}

function research_finish_ref(PDO $db, string $ref): void
{
    $db->prepare("UPDATE queue SET status = 'done' WHERE ref = ? AND status != 'done'")->execute([$ref]);
}

function research_source_chunk_count(PDO $db, int $sourceId): int
{
    $count = $db->prepare('SELECT COUNT(*) FROM chunks WHERE source_id = ?');
    $count->execute([$sourceId]);
    return (int)$count->fetchColumn();
}

function research_fetch_done(PDO $db, array $payload): bool
{
    $sourceId = (int)($payload['source_id'] ?? 0);
    if ($sourceId <= 0) {
        return false;
    }
    if (research_source_chunk_count($db, $sourceId) > 0) {
        return true;
    }
    $source = research_one($db, 'SELECT status FROM sources WHERE id = ?', [$sourceId]);
    $status = strtolower(trim((string)($source['status'] ?? '')));
    return in_array($status, ['chunked', 'done', 'skipped'], true);
}

function research_compact_lines(array $lines): array
{
    $out = [];
    foreach ($lines as $line) {
        if (!is_array($line)) {
            continue;
        }
        $row = [
            'id' => (int)($line['id'] ?? 0),
            'parent_id' => (int)($line['parent_id'] ?? 0),
            'statement' => research_clip((string)($line['statement'] ?? ''), 140),
            'status' => (string)($line['status'] ?? ''),
            'confidence' => (string)($line['confidence'] ?? ''),
            'needs_review' => (int)($line['needs_review'] ?? 0),
        ];
        $direction = trim((string)($line['direction'] ?? ''));
        if ($direction !== '') {
            $row['direction'] = research_clip($direction, 160);
        }
        $out[] = $row;
    }
    return $out;
}

function research_tree_lines(array $lines): array
{
    $out = [];
    foreach (research_compact_lines($lines) as $line) {
        $text = '#' . $line['id'] . ' parent ' . $line['parent_id'] . ' [' . $line['status'] . ' ' . $line['confidence'] . '] ' . $line['statement'];
        if (!empty($line['direction'])) {
            $text .= ' direction: ' . $line['direction'];
        }
        $out[] = $text;
    }
    return $out;
}

function research_topic_id(PDO $db, string $title, int $cycle): int
{
    if ($title === '') {
        $title = 'General';
    }
    $key = research_key($title);
    $row = research_one($db, 'SELECT id FROM topics WHERE title_key = ?', [$key]);
    if ($row) {
        return (int)$row['id'];
    }
    $db->prepare('INSERT INTO topics (title, title_key, synthesis, status, updated_cycle) VALUES (?, ?, ?, ?, ?)')
        ->execute([$title, $key, '', 'active', $cycle]);
    return (int)$db->lastInsertId();
}

function research_key(string $text): string
{
    $text = strtolower($text);
    $text = preg_replace('/[^a-z0-9]+/', ' ', $text) ?? '';
    $text = trim(preg_replace('/\s+/', ' ', $text) ?? '');
    return $text;
}

function research_id_list(mixed $value): string
{
    if (!is_array($value)) {
        $value = $value === null || $value === '' ? [] : explode(',', (string)$value);
    }
    $ids = [];
    foreach ($value as $id) {
        $id = (int)$id;
        if ($id > 0) {
            $ids[] = (string)$id;
        }
    }
    return implode(',', $ids);
}

function research_split(string $text): array
{
    $text = trim(str_replace("\r\n", "\n", $text));
    if ($text === '') {
        return [];
    }
    $max = 4800;
    $overlap = 600;
    if (strlen($text) <= $max) {
        return [['section' => '', 'text' => $text]];
    }
    $parts = preg_split("/\n\s*\n/", $text) ?: [$text];
    $chunks = [];
    $buf = '';
    $section = '';
    $flush = function () use (&$chunks, &$buf, &$section, $overlap): void {
        $buf = trim($buf);
        if ($buf === '') {
            return;
        }
        $chunks[] = ['section' => $section, 'text' => $buf];
        $buf = substr($buf, -$overlap);
    };
    foreach ($parts as $part) {
        $part = trim($part);
        if ($part === '') {
            continue;
        }
        if (preg_match('/^#{1,6}\s+(.+)/', $part, $match) === 1) {
            $section = trim($match[1]);
        }
        while (strlen($part) > $max) {
            if ($buf !== '') {
                $flush();
            }
            $chunks[] = ['section' => $section, 'text' => substr($part, 0, $max)];
            $part = substr($part, $max - $overlap);
        }
        if ($buf !== '' && strlen($buf) + strlen($part) + 2 > $max) {
            $flush();
        }
        $buf = $buf === '' ? $part : $buf . "\n\n" . $part;
    }
    $flush = null;
    $buf = trim($buf);
    if ($buf !== '') {
        $chunks[] = ['section' => $section, 'text' => $buf];
    }
    return $chunks;
}

function research_read_source(string $path, string &$skip): string
{
    $skip = '';
    $ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));
    if ($ext === 'pdf') {
        $text = research_pdftotext($path);
        if ($text === '') {
            $skip = 'No text could be read. Pass text from read_pdf on add.';
        }
        return $text;
    }
    if (!in_array($ext, ['txt', 'md', 'html', 'htm'], true)) {
        $skip = 'This source is not text or a pdf. Pass text on add.';
        return '';
    }
    $text = file_get_contents($path);
    if (!is_string($text) || trim($text) === '') {
        $skip = 'No text could be read.';
        return '';
    }
    return trim($text);
}

function research_pdftotext(string $path): string
{
    $bin = trim((string)shell_exec('command -v pdftotext 2>/dev/null'));
    if ($bin === '') {
        return '';
    }
    $cmd = escapeshellarg($bin) . ' -q -enc UTF-8 -layout ' . escapeshellarg($path) . ' -';
    $text = shell_exec($cmd);
    return is_string($text) ? trim($text) : '';
}

function research_project_file(string $path): string
{
    $path = str_replace('\\', '/', $path);
    if ($path === '' || str_contains($path, "\0") || preg_match('#(^|/)\.\.(/|$)#', $path) === 1) {
        research_out(['message' => 'Path must stay inside the project.'], 1);
    }
    $root = realpath(getcwd() ?: '.');
    if ($root === false) {
        research_out(['message' => 'The project folder is not available.'], 1);
    }
    $full = $root . '/' . ltrim($path, '/');
    $real = realpath($full);
    if ($real === false || !str_starts_with($real, $root . DIRECTORY_SEPARATOR) && $real !== $root) {
        research_out(['message' => 'Path must stay inside the project.'], 1);
    }
    if (!is_file($real)) {
        research_out(['message' => 'File not found.'], 1);
    }
    return $real;
}

function research_overlap(PDO $db, string $text): array
{
    $words = research_words($text);
    if ($words === []) {
        return [];
    }
    $scored = [];
    foreach ($db->query('SELECT id, text, status, topic_id FROM claims') as $claim) {
        $theirs = research_words((string)$claim['text']);
        $score = count(array_intersect($words, $theirs));
        if ($score < 2) {
            continue;
        }
        $scored[] = ['score' => $score, 'row' => $claim];
    }
    usort($scored, static fn(array $a, array $b): int => $b['score'] <=> $a['score']);
    $out = [];
    foreach (array_slice($scored, 0, 8) as $hit) {
        $row = $hit['row'];
        $out[] = [
            'id' => (int)$row['id'],
            'status' => (string)$row['status'],
            'topic_id' => (int)$row['topic_id'],
            'text' => (string)$row['text'],
        ];
    }
    return $out;
}

function research_topic_lines(PDO $db, string $text): array
{
    $words = research_words($text);
    $scored = [];
    foreach ($db->query('SELECT id, title, synthesis FROM topics') as $topic) {
        $theirs = research_words((string)$topic['title'] . ' ' . (string)$topic['synthesis']);
        $score = count(array_intersect($words, $theirs));
        if ($score < 1) {
            continue;
        }
        $scored[] = ['score' => $score, 'row' => $topic];
    }
    usort($scored, static fn(array $a, array $b): int => $b['score'] <=> $a['score']);
    $out = [];
    foreach (array_slice($scored, 0, 8) as $hit) {
        $row = $hit['row'];
        $synthesis = (string)$row['synthesis'];
        if (strlen($synthesis) > 240) {
            $synthesis = substr($synthesis, 0, 240);
        }
        $out[] = ['id' => (int)$row['id'], 'title' => (string)$row['title'], 'synthesis' => $synthesis];
    }
    return $out;
}

function research_words(string $text): array
{
    preg_match_all('/[a-z0-9]{4,}/i', strtolower($text), $match);
    return array_values(array_unique($match[0] ?? []));
}

function research_public_chunk(array $chunk): array
{
    return [
        'id' => (int)$chunk['id'],
        'section' => (string)$chunk['section'],
        'text' => (string)$chunk['text'],
        'source_title' => (string)($chunk['source_title'] ?? ''),
        'source_year' => (string)($chunk['source_year'] ?? ''),
    ];
}

function research_cited_chunks(PDO $db, array $claims, int $except): array
{
    $ids = [];
    foreach ($claims as $claim) {
        foreach (explode(',', (string)($claim['chunk_ids'] ?? '')) as $id) {
            $id = (int)$id;
            if ($id > 0 && $id !== $except) {
                $ids[$id] = true;
            }
        }
    }
    $out = [];
    foreach (array_slice(array_keys($ids), 0, 3) as $id) {
        $row = research_one($db, 'SELECT id, section, text FROM chunks WHERE id = ?', [$id]);
        if (!$row) {
            continue;
        }
        $text = (string)$row['text'];
        if (strlen($text) > 2000) {
            $text = substr($text, 0, 2000);
        }
        $out[] = ['id' => (int)$row['id'], 'section' => (string)$row['section'], 'text' => $text];
    }
    return $out;
}
