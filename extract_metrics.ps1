param([string]$fname)

$resultsDir = "c:\Users\Admin\Downloads\terravo-load-tests\terravo-load-tests\tests\load\results"
$file = Join-Path $resultsDir $fname

if (-not (Test-Path $file)) { Write-Host "NOT FOUND: $fname"; exit }

$sum = 0.0; $cnt = 0; $maxV = [double]::MinValue; $values = [System.Collections.Generic.List[double]]::new()
$failSum = 0.0; $failCnt = 0; $reqCnt = 0; $vusMax = 0.0; $iterCnt = 0

foreach ($line in [System.IO.File]::ReadLines($file)) {
    try {
        $obj = $line | ConvertFrom-Json -ErrorAction SilentlyContinue
        if ($null -ne $obj -and $obj.type -eq "Point") {
            $v = [double]$obj.data.value
            switch ($obj.metric) {
                "http_req_duration" { $sum += $v; $cnt++; if ($v -gt $maxV) { $maxV = $v }; $values.Add($v) }
                "http_req_failed"   { $failSum += $v; $failCnt++ }
                "http_reqs"         { $reqCnt++ }
                "vus"               { if ($v -gt $vusMax) { $vusMax = $v } }
                "iterations"        { $iterCnt++ }
            }
        }
    } catch {}
}

Write-Host "FILE=$fname"
if ($cnt -gt 0) {
    $sorted = $values | Sort-Object
    $n = $sorted.Count
    $p95idx = [math]::Min([int][math]::Floor($n * 0.95), $n-1)
    $p99idx = [math]::Min([int][math]::Floor($n * 0.99), $n-1)
    $avg = $sum / $cnt
    Write-Host "avg_ms=$([math]::Round($avg,2))"
    Write-Host "p95_ms=$([math]::Round($sorted[$p95idx],2))"
    Write-Host "p99_ms=$([math]::Round($sorted[$p99idx],2))"
    Write-Host "max_ms=$([math]::Round($maxV,2))"
    Write-Host "http_req_count=$n"
} else {
    Write-Host "http_req_duration=NO_DATA"
}
if ($failCnt -gt 0) {
    Write-Host "fail_rate_pct=$(($failSum/$failCnt*100).ToString('F4'))"
} else {
    Write-Host "fail_rate_pct=NO_DATA"
}
Write-Host "http_reqs_count=$reqCnt"
Write-Host "vus_max=$vusMax"
Write-Host "iterations=$iterCnt"
