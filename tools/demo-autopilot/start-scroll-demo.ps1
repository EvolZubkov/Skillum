# Starts the scrolling autopilot (a long directory of counterparties stitched from a series of screenshots) from its own folder; extra arguments go to the script as they are.
# The login comes from SKILLUM_EMAIL / SKILLUM_PASSWORD; when they are not set, the local dev acceptance
# account is used, so the run on http://localhost:8081 logs in by itself. For a stand, set both variables
# to that stand's account before the run.
# For a screen recording without a voice: start-scroll-demo.ps1 --auto --captions (a caption plate says what each step does).
if (-not $env:SKILLUM_EMAIL) { $env:SKILLUM_EMAIL = "acceptance@local.test" }
if (-not $env:SKILLUM_PASSWORD) { $env:SKILLUM_PASSWORD = "Acceptance!2026" }
Set-Location -LiteralPath $PSScriptRoot
node scroll-autopilot.mjs @args
