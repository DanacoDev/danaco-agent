<?php

require __DIR__ . '/../src/bootstrap.php';

if (PHP_SAPI !== 'cli') {
    fwrite(STDERR, "Run this from the command line.\n");
    exit(1);
}

$workflowId = (int)($argv[1] ?? 0);
$runId = isset($argv[2]) && $argv[2] !== '' ? (int)$argv[2] : 0;
$jobId = isset($argv[3]) && $argv[3] !== '' ? (int)$argv[3] : 0;
if ($workflowId <= 0) {
    fwrite(STDERR, "Missing workflow id.\n");
    exit(1);
}

$db = Database::instance();
$workflow = $db->workflow($workflowId);
if (!$workflow) {
    $db->loopWrite($jobId > 0 ? $jobId : null, null, 'heartbeat', 'process', 'Workflow ' . $workflowId . ' missing · not started');
    exit(0);
}

try {
    (new WorkflowRunner($db))->run($workflowId, $runId > 0 ? $runId : null, $jobId > 0 ? $jobId : null);
} catch (Throwable $e) {
    fwrite(STDERR, $e->getMessage() . "\n");
    exit(1);
}
