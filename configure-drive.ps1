param([string]$ClientId,[string]$EdgeWebClientId)
$ErrorActionPreference='Stop'
if(!$ClientId -and !$EdgeWebClientId){throw 'Supply -ClientId (Chrome Extension OAuth) or -EdgeWebClientId (Google Web application OAuth). No client secret.'}
function CheckId([string]$id){if($id -notmatch '^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$'){throw 'Expected a public Google OAuth client ID.'}}
if($ClientId){CheckId $ClientId;$p=Join-Path $PSScriptRoot 'manifest.json';$m=Get-Content -LiteralPath $p -Raw|ConvertFrom-Json -AsHashtable;$m['oauth2']=@{client_id=$ClientId;scopes=@('https://www.googleapis.com/auth/drive.file')};[IO.File]::WriteAllText($p,($m|ConvertTo-Json -Depth 20),[Text.UTF8Encoding]::new($false))}
if($EdgeWebClientId){CheckId $EdgeWebClientId;$p=Join-Path $PSScriptRoot 'drive-oauth-config.json';[IO.File]::WriteAllText($p,(@{edgeWebClientId=$EdgeWebClientId}|ConvertTo-Json),[Text.UTF8Encoding]::new($false))}
Write-Output 'Configured requested browser client ID(s). Reload extension, then Connect Drive. No secret written.'
