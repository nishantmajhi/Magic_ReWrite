# Drives the built app through Windows UI Automation, the way a person would:
# Open Document and the Open dialog, each canvas's copy button, the Insert
# tab, a paste with Ctrl+V, Download and the Save dialog, then Download again
# and Cancel. Run by tests/app/run.mjs, which checks what this writes to
# -Result. WebView2 gives UI Automation each element's id as its
# AutomationId and its class attribute as its ClassName, which is how the
# page's elements are found.
param(
  [Parameter(Mandatory)] [string] $Exe,
  [Parameter(Mandatory)] [string] $Docx,
  [Parameter(Mandatory)] [string] $SaveAs,
  [Parameter(Mandatory)] [string] $Result
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms
Add-Type -Path (Join-Path $PSScriptRoot 'FileDialog.cs')

$AE = [System.Windows.Automation.AutomationElement]
$Scope = [System.Windows.Automation.TreeScope]
$Invoke = [System.Windows.Automation.InvokePattern]::Pattern
$Value = [System.Windows.Automation.ValuePattern]::Pattern

function Wait-Until([string] $what, [scriptblock] $test, [int] $seconds = 30) {
  $deadline = [DateTime]::Now.AddSeconds($seconds)
  while ($true) {
    $r = & $test
    if ($r) { return $r }
    if ([DateTime]::Now -gt $deadline) { throw "timed out waiting for $what" }
    Start-Sleep -Milliseconds 150
  }
}

function Find-Id($root, [string] $id) {
  $root.FindFirst($Scope::Descendants, (New-Object System.Windows.Automation.PropertyCondition($AE::AutomationIdProperty, $id)))
}

function Find-All($root, $property, $value) {
  @($root.FindAll($Scope::Descendants, (New-Object System.Windows.Automation.PropertyCondition($property, $value))))
}

function Press($element) { $element.GetCurrentPattern($Invoke).Invoke() }

# The file dialog the app has open: the Open dialog of the page's file input,
# or the Save dialog. UI Automation lists it under the window that owns it.
# WebView2 also keeps an empty, hidden one there, which has no title.
function Find-Dialog($owner) {
  $cond = New-Object System.Windows.Automation.PropertyCondition($AE::ClassNameProperty, '#32770')
  @($owner.FindAll($Scope::Children, $cond)) | Where-Object { $_.Current.Name } | Select-Object -First 1
}

# Type a path into a file dialog's name box and press its default button.
# Returns what the box held before: the name the dialog offered.
function Complete-Dialog($dialog, [string] $path) {
  $hwnd = [IntPtr] $dialog.Current.NativeWindowHandle
  $box = Wait-Until 'the file name box' { $b = [FileDialog]::NameBox($hwnd); if ($b -ne [IntPtr]::Zero) { $b } }
  $before = [FileDialog]::GetText($box)
  [FileDialog]::SetText($box, $path)
  [void] [FileDialog]::Press($hwnd, [FileDialog]::IDOK)
  [void] (Wait-Until 'the dialog to close' { -not (Find-Dialog $script:win) })
  $before
}

# The clipboard, or nothing while another process has it open.
function Read-Clipboard {
  try { $t = [System.Windows.Forms.Clipboard]::GetText() } catch { return $null }
  if ($t) { $t -replace "`r`n", "`n" } else { $null }
}

function Write-Clipboard([string] $text) {
  [void] (Wait-Until 'the clipboard' {
    try { if ($text) { [System.Windows.Forms.Clipboard]::SetText($text) } else { [System.Windows.Forms.Clipboard]::Clear() }; $true } catch { $false }
  } 10)
}

$out = [ordered]@{}
$proc = Start-Process -FilePath $Exe -PassThru
try {
  $hwnd = Wait-Until 'the app window' { $proc.Refresh(); if ($proc.MainWindowHandle -ne 0) { $proc.MainWindowHandle } } 60
  $script:win = $AE::FromHandle($hwnd)
  $out.windowTitle = $win.Current.Name
  $open = Wait-Until 'the page' { Find-Id $win 'openBtn' } 60

  # Open Document, and the Open dialog it shows. The button is on screen
  # before the page's script has wired it up, so it is pressed again until
  # the dialog appears.
  $dialog = Wait-Until 'the Open dialog' {
    Press $open
    $d = $null
    for ($i = 0; $i -lt 10 -and -not $d; $i++) { Start-Sleep -Milliseconds 200; $d = Find-Dialog $win }
    $d
  } 60
  $out.openDialogTitle = $dialog.Current.Name
  [void] (Complete-Dialog $dialog $Docx)
  $close = Find-Id $win 'closeBtn'
  [void] (Wait-Until 'the document to be extracted' { $close.Current.IsEnabled } 60)

  # Copy each canvas with its copy button.
  $copyButtons = Find-All $win $AE::ClassNameProperty 'rp-copy-btn'
  $out.canvases = @()
  foreach ($b in $copyButtons) {
    Write-Clipboard ''
    Press $b
    $out.canvases += Wait-Until 'the copied canvas' { Read-Clipboard }
  }

  # Revise: every line that has text gets "Revised " in front of it.
  $out.revised = @($out.canvases | ForEach-Object { [regex]::Replace($_, '(?m)^(?=\S)', 'Revised ') })

  # The Insert tab, and a paste into each of its canvases.
  Press (Find-Id $win 'insertTab')
  $targets = Wait-Until 'the paste canvases' {
    $c = Find-All $win $AE::ClassNameProperty 'humanized-content'
    if ($c.Count -ge $out.revised.Count) { , $c }
  }
  $download = Find-Id $win 'downloadHumanizedBtn'
  for ($i = 0; $i -lt $out.revised.Count; $i++) {
    Write-Clipboard ($out.revised[$i] -replace "`n", "`r`n")
    $targets[$i].SetFocus()
    Start-Sleep -Milliseconds 300
    [System.Windows.Forms.SendKeys]::SendWait('^v')
  }
  [void] (Wait-Until 'Download to be enabled' { $download.Current.IsEnabled } 30)
  $out.downloadLabel = $download.Current.Name

  # Download, and the Save dialog.
  Press $download
  $dialog = Wait-Until 'the Save dialog' { Find-Dialog $win }
  $out.saveDialogTitle = $dialog.Current.Name
  $out.offeredName = Complete-Dialog $dialog $SaveAs
  [void] (Wait-Until 'the file to be saved' { Test-Path -LiteralPath $SaveAs })
  $out.savedLabel = Wait-Until 'the saved label' { $n = $download.Current.Name; if ($n -match 'Downloaded') { $n } }

  # Download again, and Cancel.
  [void] (Wait-Until 'Download to be ready again' { $download.Current.IsEnabled -and $download.Current.Name -notmatch 'Downloaded' } 15)
  $labelBefore = $download.Current.Name
  $savedAt = (Get-Item -LiteralPath $SaveAs).LastWriteTimeUtc
  Press $download
  $dialog = Wait-Until 'the second Save dialog' { Find-Dialog $win }
  [void] [FileDialog]::Press([IntPtr] $dialog.Current.NativeWindowHandle, [FileDialog]::IDCANCEL)
  [void] (Wait-Until 'the dialog to close' { -not (Find-Dialog $win) })
  Start-Sleep -Milliseconds 500
  $out.cancel = [ordered]@{
    labelBefore = $labelBefore
    labelAfter = $download.Current.Name
    enabled = $download.Current.IsEnabled
    fileUnchanged = ((Get-Item -LiteralPath $SaveAs).LastWriteTimeUtc -eq $savedAt)
    filesInFolder = @(Get-ChildItem -LiteralPath (Split-Path $SaveAs) | ForEach-Object Name)
  }
} catch {
  $out.error = "$($_.Exception.Message) at line $($_.InvocationInfo.ScriptLineNumber)"
} finally {
  if (-not $proc.HasExited) {
    [void] $proc.CloseMainWindow()
    if (-not $proc.WaitForExit(5000)) { $proc.Kill() }
  }
  $out | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $Result -Encoding UTF8
}
