<#
  Chạy lại các bộ kiểm thử của VDAgent và lưu kết quả ra file.

  ─── CÁCH CHẠY ─────────────────────────────────────────────────────────────
  Mở PowerShell ở thư mục gốc dự án (P-170-linh) rồi gõ một trong các lệnh:

    # Ba tầng không cần Docker: máy chủ cầu nối, động cơ dữ liệu, đầu-cuối (khoảng 8-10 phút)
    powershell -ExecutionPolicy Bypass -File scripts\run-tests.ps1

    # Thêm tầng tích hợp với PostgreSQL, MySQL, MariaDB thật (Docker Desktop phải đang chạy)
    powershell -ExecutionPolicy Bypass -File scripts\run-tests.ps1 -Integration

    # Đủ năm tầng như Bảng 6.1 của báo cáo
    powershell -ExecutionPolicy Bypass -File scripts\run-tests.ps1 -Integration -Live

    # Chỉ chạy lại một vài tầng (chọn trong: server, integration, engine, e2e, live)
    powershell -ExecutionPolicy Bypass -File scripts\run-tests.ps1 -Only engine,e2e

  "-ExecutionPolicy Bypass" chỉ cho phép chạy script này một lần, không đổi cài đặt của máy.
  -Live mà không có -Integration thì chỉ chạy kịch bản CSV; ba kịch bản CSDL tự bỏ qua.

  ─── KẾT QUẢ ───────────────────────────────────────────────────────────────
  Mỗi lần chạy tạo một thư mục test-reports\<ngày>_<giờ>\ gồm:

    TOM-TAT.md                  bảng tổng hợp: đạt / lỗi / bỏ qua, thời gian, commit, cấu hình máy
    1-may-chu-cau-noi.log/.xml  pytest: nhật ký từng ca và JUnit XML
    2-tich-hop.log/.xml         pytest tầng tích hợp (khi có -Integration)
    3-dong-co-du-lieu.*         Playwright engine.spec.js: .log, .json và thư mục -html
    4-dau-cuoi.*                Playwright app.spec.js
    5-truc-tiep.*               Playwright live.spec.js (khi có -Live)

  Mở báo cáo HTML của Playwright (từng ca, ảnh chụp và trace khi lỗi):
    cd frontend
    npx playwright show-report ..\test-reports\<ngày>_<giờ>\4-dau-cuoi-html

  ─── LỆNH GỐC (nếu muốn tự gõ từng tầng) ───────────────────────────────────
    1. Máy chủ cầu nối:  .venv\Scripts\python.exe -m pytest tests/test_api tests/test_sources.py -v
    2. Tích hợp:         docker compose -f tests/integration/docker-compose.yml up -d --wait
                         $env:VDAGENT_TEST_DATABASES=1; .venv\Scripts\python.exe -m pytest tests/integration -v
                         docker compose -f tests/integration/docker-compose.yml down -v
    3. Động cơ dữ liệu:  cd frontend; npx playwright test e2e/engine.spec.js --project=desktop-chromium
    4. Đầu-cuối:         cd frontend; npx playwright test e2e/app.spec.js --project=desktop-chromium
    5. Trực tiếp:        (terminal 1) .venv\Scripts\python.exe -m uvicorn src.main:app --port 8000
                         (terminal 2) cd frontend; $env:PLAYWRIGHT_LIVE=1; $env:VDAGENT_TEST_DATABASES=1
                                      npx playwright test e2e/live.spec.js --project=desktop-chromium
  Báo cáo chỉ tính bản desktop (--project=desktop-chromium); bỏ cờ này thì chạy thêm bản điện thoại.
#>

param(
  [switch]$Integration,
  [switch]$Live,
  [ValidateSet("server", "integration", "engine", "e2e", "live")]
  [string[]]$Only
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$compose = "tests/integration/docker-compose.yml"

# PowerShell 5.1 đọc đầu ra của chương trình khác bằng bảng mã cũ; chuyển sang UTF-8 để giữ dấu tiếng Việt.
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
$env:PYTHONIOENCODING = "utf-8"

if ($Only) {
  $tiers = $Only
} else {
  $tiers = @("server")
  if ($Integration) { $tiers += "integration" }
  $tiers += @("engine", "e2e")
  if ($Live) { $tiers += "live" }
}

$stamp = Get-Date -Format "yyyy-MM-dd_HHmm"
$out = Join-Path $root "test-reports\$stamp"
New-Item -ItemType Directory -Force -Path $out | Out-Null

$python = Join-Path $root ".venv\Scripts\python.exe"
if (-not (Test-Path $python)) { $python = "python" }

$rows = New-Object System.Collections.Generic.List[object]
$dockerStarted = $false
$serverProcess = $null
$envNames = @("VDAGENT_TEST_DATABASES", "PLAYWRIGHT_LIVE", "PLAYWRIGHT_HTML_OUTPUT_DIR", "PLAYWRIGHT_HTML_OPEN", "PLAYWRIGHT_JSON_OUTPUT_FILE")

# Chạy một lệnh, vừa hiện ra màn hình vừa ghi vào $LogPath. Trả về mã thoát và số giây.
function Invoke-Logged([string]$LogPath, [scriptblock]$Block) {
  $started = Get-Date
  $captured = @()
  & $Block | Tee-Object -Variable captured | Out-Host
  $exitCode = $LASTEXITCODE
  $captured | Out-File -FilePath $LogPath -Encoding utf8
  [pscustomobject]@{ ExitCode = $exitCode; Seconds = ((Get-Date) - $started).TotalSeconds }
}

# Số ca đạt / lỗi / bỏ qua trong tệp JUnit XML mà pytest ghi ra.
function Read-JUnit([string]$Path) {
  [xml]$xml = Get-Content -Path $Path -Raw -Encoding UTF8
  $suite = if ($xml.testsuites) { @($xml.testsuites.testsuite)[0] } else { $xml.testsuite }
  $failed = [int]$suite.failures + [int]$suite.errors
  $skipped = [int]$suite.skipped
  [pscustomobject]@{ Passed = [int]$suite.tests - $failed - $skipped; Failed = $failed; Skipped = $skipped; TestSeconds = [double]$suite.time }
}

# Tổng thời gian của từng ca trong báo cáo JSON của Playwright (cách tính của Bảng 6.1).
function Get-ResultMilliseconds($suites) {
  $total = 0.0
  foreach ($suite in @($suites)) {
    if ($null -eq $suite) { continue }
    foreach ($spec in @($suite.specs)) {
      if ($null -eq $spec) { continue }
      foreach ($test in @($spec.tests)) {
        if ($null -eq $test) { continue }
        foreach ($result in @($test.results)) { if ($result) { $total += [double]$result.duration } }
      }
    }
    $total += Get-ResultMilliseconds $suite.suites
  }
  return $total
}

function Read-PlaywrightJson([string]$Path) {
  $report = Get-Content -Path $Path -Raw -Encoding UTF8 | ConvertFrom-Json
  [pscustomobject]@{
    Passed = [int]$report.stats.expected + [int]$report.stats.flaky
    Failed = [int]$report.stats.unexpected
    Skipped = [int]$report.stats.skipped
    TestSeconds = (Get-ResultMilliseconds $report.suites) / 1000
  }
}

function Add-Row([string]$Tier, [string]$Files, $Counts, $Run, [string]$Details) {
  $rows.Add([pscustomobject]@{ Tier = $Tier; Files = $Files; Counts = $Counts; Run = $Run; Details = $Details })
}

# Tầng 1 và 2: pytest, ghi nhật ký (.log) và JUnit XML (.xml).
function Invoke-Pytest([string]$Name, [string]$Tier, [string[]]$Targets) {
  $xmlPath = Join-Path $out "$Name.xml"
  $run = Invoke-Logged (Join-Path $out "$Name.log") { & $python -m pytest @Targets -v --durations=5 "--junitxml=$xmlPath" }
  $counts = if (Test-Path $xmlPath) { Read-JUnit $xmlPath } else { $null }
  Add-Row $Tier ($Targets -join ", ") $counts $run "$Name.log, $Name.xml"
}

# Tầng 3, 4 và 5: Playwright trên desktop, ghi nhật ký (.log), báo cáo JSON (.json) và HTML (-html\).
function Invoke-Playwright([string]$Name, [string]$Tier, [string]$Spec) {
  $env:PLAYWRIGHT_HTML_OUTPUT_DIR = Join-Path $out "$Name-html"
  $env:PLAYWRIGHT_HTML_OPEN = "never"
  $env:PLAYWRIGHT_JSON_OUTPUT_FILE = Join-Path $out "$Name.json"
  $artifacts = Join-Path $out "$Name-artifacts"
  Push-Location (Join-Path $root "frontend")
  try {
    $run = Invoke-Logged (Join-Path $out "$Name.log") {
      npx.cmd playwright test $Spec --project=desktop-chromium --reporter=list,html,json "--output=$artifacts"
    }
  } finally {
    Pop-Location
  }
  $counts = if (Test-Path $env:PLAYWRIGHT_JSON_OUTPUT_FILE) { Read-PlaywrightJson $env:PLAYWRIGHT_JSON_OUTPUT_FILE } else { $null }
  Add-Row $Tier $Spec $counts $run "$Name.log, $Name-html\"
}

# Ba máy chủ CSDL dùng một lần, ở các cổng 56432, 56306, 56307.
function Start-TestDatabases {
  Write-Host "Bật PostgreSQL, MySQL, MariaDB thử trong Docker..."
  docker compose -f $compose up -d --wait
  if ($LASTEXITCODE -ne 0) { throw "Không bật được CSDL thử. Docker Desktop đã chạy chưa?" }
  $script:dockerStarted = $true
  $env:VDAGENT_TEST_DATABASES = "1"
}

function Test-BridgeServer {
  try { (Invoke-WebRequest -Uri "http://127.0.0.1:8000/health" -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200 } catch { $false }
}

# Máy chủ cầu nối ở cổng 8000 cho tầng trực tiếp; dùng luôn nếu nó đã chạy sẵn.
function Start-BridgeServer {
  if (Test-BridgeServer) { Write-Host "Máy chủ cầu nối đã chạy ở cổng 8000, dùng luôn."; return }
  Write-Host "Bật máy chủ cầu nối ở cổng 8000..."
  $script:serverProcess = Start-Process -FilePath $python -ArgumentList @("-m", "uvicorn", "src.main:app", "--port", "8000") `
    -WorkingDirectory $root -NoNewWindow -PassThru `
    -RedirectStandardOutput (Join-Path $out "5-may-chu.out.log") -RedirectStandardError (Join-Path $out "5-may-chu.err.log")
  for ($i = 0; $i -lt 60; $i++) {
    if (Test-BridgeServer) { return }
    Start-Sleep -Seconds 1
  }
  throw "Máy chủ cầu nối không trả lời ở http://127.0.0.1:8000/health sau 60 giây."
}

function Format-Seconds($Seconds) {
  if ($null -eq $Seconds) { return "" }
  if ($Seconds -ge 90) { return ("{0:0.0} phút" -f ($Seconds / 60)) }
  return ("{0:0.0} giây" -f $Seconds)
}

function Write-Summary {
  $commit = (git -C $root rev-parse --short HEAD)
  $dirty = if (git -C $root status --porcelain) { " (có thay đổi chưa commit)" } else { "" }
  $cpu = (Get-CimInstance Win32_Processor | Select-Object -First 1).Name.Trim()
  $ram = "{0:0.0}" -f ((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB)
  $os = (Get-CimInstance Win32_OperatingSystem).Caption
  $pythonVersion = (& $python --version)
  $nodeVersion = (node --version)
  Push-Location (Join-Path $root "frontend")
  try { $playwrightVersion = (npx.cmd playwright --version) -replace "^Version\s*", "" } finally { Pop-Location }
  $argText = (@(
    if ($Integration) { "-Integration" }
    if ($Live) { "-Live" }
    if ($Only) { "-Only " + ($Only -join ",") }
  ) -join " ")

  $lines = @(
    "# Kết quả kiểm thử VDAgent, $(Get-Date -Format 'dd/MM/yyyy HH:mm')",
    "",
    "- Commit: $commit$dirty",
    "- Máy: $cpu, $ram GB RAM, $os",
    "- $pythonVersion · Node $nodeVersion · Playwright $playwrightVersion",
    "- Lệnh chạy lại: ``powershell -ExecutionPolicy Bypass -File scripts\run-tests.ps1$(if ($argText) { " $argText" })``",
    "",
    "| Tầng | Tệp | Đạt | Lỗi | Bỏ qua | Thời gian các ca | Cả lượt chạy | Chi tiết |",
    "|---|---|---|---|---|---|---|---|"
  )
  foreach ($row in $rows) {
    if ($row.Counts) {
      $c = $row.Counts
      $lines += "| $($row.Tier) | $($row.Files) | $($c.Passed) | $($c.Failed) | $($c.Skipped) | $(Format-Seconds $c.TestSeconds) | $(Format-Seconds $row.Run.Seconds) | $($row.Details) |"
    } else {
      $lines += "| $($row.Tier) | $($row.Files) | ? | ? | ? | | $(Format-Seconds $row.Run.Seconds) | không đọc được kết quả, xem $($row.Details) |"
    }
  }
  $lines += @(
    "",
    "*Thời gian các ca* là tổng thời gian chạy từng ca, cách tính của Bảng 6.1 trong báo cáo. *Cả lượt chạy* tính thêm",
    "thời gian khởi động trình duyệt và máy chủ giao diện. Playwright chỉ chạy bản desktop (``--project=desktop-chromium``)."
  )
  $lines | Out-File -FilePath (Join-Path $out "TOM-TAT.md") -Encoding utf8
}

Push-Location $root
try {
  foreach ($tier in $tiers) {
    Write-Host ""
    Write-Host "=== $tier ===" -ForegroundColor Cyan
    switch ($tier) {
      "server"      { Invoke-Pytest "1-may-chu-cau-noi" "Máy chủ cầu nối" @("tests/test_api", "tests/test_sources.py") }
      "integration" { Start-TestDatabases; Invoke-Pytest "2-tich-hop" "Tích hợp" @("tests/integration") }
      "engine"      { Invoke-Playwright "3-dong-co-du-lieu" "Động cơ dữ liệu" "e2e/engine.spec.js" }
      "e2e"         { Invoke-Playwright "4-dau-cuoi" "Đầu-cuối" "e2e/app.spec.js" }
      "live"        { Start-BridgeServer; $env:PLAYWRIGHT_LIVE = "1"; Invoke-Playwright "5-truc-tiep" "Trực tiếp" "e2e/live.spec.js" }
    }
  }
} finally {
  if ($serverProcess) { Stop-Process -Id $serverProcess.Id -Force -ErrorAction SilentlyContinue }
  if ($dockerStarted) { docker compose -f $compose down -v }
  Write-Summary
  foreach ($name in $envNames) { Remove-Item "Env:$name" -ErrorAction SilentlyContinue }
  Pop-Location
  Write-Host ""
  Write-Host "Kết quả đã lưu ở $out" -ForegroundColor Green
  Write-Host "Tóm tắt: $(Join-Path $out 'TOM-TAT.md')"
}

if ($rows | Where-Object { -not $_.Counts -or $_.Counts.Failed -gt 0 }) { exit 1 }
