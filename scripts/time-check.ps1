$est = [System.TimeZoneInfo]::FindSystemTimeZoneById('Eastern Standard Time')
$now = [System.TimeZoneInfo]::ConvertTime((Get-Date).ToUniversalTime(), $est)
Write-Host ('EST_NOW: ' + $now.ToString('yyyy-MM-dd HH:mm:ss'))
$eightAm = $now.Date.AddHours(8)
if ($now -ge $eightAm) { $eightAm = $eightAm.AddDays(1) }
$secs = [int]($eightAm - $now).TotalSeconds
Write-Host ('TARGET_8AM_EST: ' + $eightAm.ToString('yyyy-MM-dd HH:mm:ss'))
Write-Host ('SECONDS_TO_8AM: ' + $secs)
Write-Host ('HOURS_TO_8AM: ' + [math]::Round($secs / 3600, 2))
