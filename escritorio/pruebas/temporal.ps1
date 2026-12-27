# TEMPORAL: se quita antes del PR
$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$raiz = (Resolve-Path "$PSScriptRoot\..\..").Path
$obra = Join-Path $env:RUNNER_TEMP "firma"; New-Item -ItemType Directory -Force $obra | Out-Null
$base = "$env:windir\schemas\CodeIntegrity\ExamplePolicies\SmartAppControl.xml"
"== Politica base: $base $(Test-Path $base)"
[xml]$x = Get-Content $base
"   reglas: " + (($x.SiPolicy.Rules.Rule | % { $_.Option }) -join " | ")
$ids = @()
foreach ($modo in "ConNube","SinNube") {
  [xml]$p = Get-Content $base
  $ns = $p.SiPolicy.NamespaceURI
  $quitar = @("Enabled:Conditional Windows Lockdown Policy")
  if ($modo -eq "SinNube") { $quitar += "Enabled:Intelligent Security Graph Authorization" }
  foreach ($r in @($p.SiPolicy.Rules.Rule)) { if ($quitar -contains $r.Option) { [void]$p.SiPolicy.Rules.RemoveChild($r) } }
  $f = "$obra\$modo.xml"; $p.Save($f)
  Set-CIPolicyIdInfo -FilePath $f -ResetPolicyID -PolicyName "Mesa$modo" | Out-Null
  Set-RuleOption -FilePath $f -Option 3
  [xml]$q = Get-Content $f; $id = $q.SiPolicy.PolicyID; $ids += $id
  "   $modo reglas: " + (($q.SiPolicy.Rules.Rule | % { $_.Option }) -join " | ")
  ConvertFrom-CIPolicy -XmlFilePath $f -BinaryFilePath "$obra\$id.cip" | Out-Null
  (CiTool.exe --update-policy "$obra\$id.cip" -json) -join " "
}
& appidtel.exe start -mionly 2>&1 | Out-Null
$act = (CiTool.exe -lp -json | Out-String | ConvertFrom-Json).Policies | ? { $_.FriendlyName -like "Mesa*" }
$act | % { "   activa: $($_.FriendlyName) aplicada=$($_.IsEnforced) autorizada=$($_.IsAuthorized)" }
if (@($act | ? { $_.IsEnforced }).Count -ne 2) { "AVISO: no estan activas las dos" }
Start-Sleep 5

function Anotado($desde, $que) {
  Start-Sleep 4
  $vistos = @{}
  foreach ($log in "Microsoft-Windows-CodeIntegrity/Operational","Microsoft-Windows-AppLocker/MSI and Script") {
    Get-WinEvent -FilterHashtable @{ LogName = $log; StartTime = $desde; Id = 3076,3077,8028,8029 } -ErrorAction SilentlyContinue | % {
      $d = @{}; ([xml]$_.ToXml()).Event.EventData.Data | % { $d[$_.Name] = $_."#text" }
      $arch = if ($d["File Name"]) { $d["File Name"] } else { $d["FilePath"] }
      $vistos["$($_.Id) [$($d['PolicyName'])] $arch  <- $($d['Process Name'])"] = 1
    }
  }
  "== $que : $($vistos.Count) anotaciones de bloqueo"
  $vistos.Keys | sort | select -First 60 | % { "     $_" }
}
Anotado (Get-Date).AddSeconds(-5) "fondo, sin hacer nada"

"== 1. El comando del README, pegado en cmd"
$linea = (Get-Content "$raiz\README.md" -Encoding UTF8 | ? { $_ -match '^\s*cmd /c "cd /d' }).Trim()
"   $linea"
$casaReal = $env:USERPROFILE
[IO.File]::WriteAllText("$obra\pegar.txt", "$linea`r`nexit`r`n", [Text.Encoding]::ASCII)
[IO.File]::WriteAllText("$obra\pegar.cmd", "@cmd.exe < `"$obra\pegar.txt`" 2>&1`r`n", [Text.Encoding]::ASCII)
foreach ($caso in @(@("cmd","Jose Perez"),@("powershell",("Jos" + [char]0xE9 + " N" + [char]0xFA + [char]0xF1 + "ez")))) {
  $casa = Join-Path $obra $caso[1]; New-Item -ItemType Directory -Force $casa | Out-Null
  $env:USERPROFILE = $casa; $env:MESA_PUERTO = "18590"; $env:MESA_PERFIL = "$obra\perfil"
  $t = Get-Date
  if ($caso[0] -eq "cmd") { & "$obra\pegar.cmd" | select -Last 12 | % { "     $_" } } else { powershell.exe -NoProfile -Command $linea 2>&1 | select -Last 12 | % { "     $_" } }
  $ok = $false; for ($i = 0; $i -lt 60 -and -not $ok; $i++) { try { $h = Invoke-RestMethod "http://127.0.0.1:18590/api/hello" -TimeoutSec 3; $ok = $true } catch { Start-Sleep 1 } }
  "   desde $($caso[0]), carpeta '$($caso[1])': contesta=$ok  $($h | ConvertTo-Json -Compress)"
  Start-Sleep 5
  "   ventanas: " + ((Get-Process msedge -ErrorAction SilentlyContinue | ? { $_.MainWindowHandle -ne 0 } | % { $_.MainWindowTitle }) -join " | ")
  $esc = [Environment]::GetFolderPath("Desktop"); $lnks = @("$casaReal\Desktop\Mesa.lnk","$casa\Desktop\Mesa.lnk","$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Mesa.lnk")
  $lnks | % { "   icono $_ : $(Test-Path $_)" }
  $marca = @(Get-ChildItem "$casa\MesaDnD" -Recurse -File | ? { Get-Item -LiteralPath $_.FullName -Stream Zone.Identifier -ErrorAction SilentlyContinue }).Count
  "   archivos con marca de internet: $marca; mesa.zip borrado: $(-not (Test-Path "$casa\MesaDnD\mesa.zip")); datos: $(Test-Path "$casa\MesaDnD\Mesa\data")"
  Anotado $t "comando del README desde $($caso[0])"
  if ($caso[0] -eq "cmd") {
    $antes = (Get-ChildItem "$casa\MesaDnD" -Recurse -File | measure LastWriteTime -Maximum).Count
    "   repetirlo con la carpeta ya puesta:"; & "$obra\pegar.cmd" | select -Last 4 | % { "     $_" }
    "   archivos antes $antes, despues $((Get-ChildItem "$casa\MesaDnD" -Recurse -File).Count)"
  }
  Get-CimInstance Win32_Process | ? { $_.CommandLine -like "*$obra*" -and $_.ProcessId -ne $PID -and $_.Name -in "node.exe","msedge.exe" } | % { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep 3
}
$env:USERPROFILE = $casaReal; Remove-Item Env:MESA_PUERTO, Env:MESA_PERFIL

$inst = "$raiz\escritorio\salida\Mesa-Instalador.exe"
function Probar($exe, $que) {
  $t = Get-Date
  Start-Process $exe -ArgumentList "/S" -Wait
  $m = Get-ChildItem "$env:LOCALAPPDATA\Programs" -Recurse -Filter Mesa.exe | select -First 1
  Anotado $t $que
  $u = Get-ChildItem $m.DirectoryName -Filter "Uninstall*.exe" | select -First 1
  Start-Process $u.FullName -ArgumentList "/S" -Wait
  for ($n = 0; $n -lt 60 -and (Test-Path $m.FullName); $n++) { Start-Sleep 1 }
}
Probar $inst "2. instalador sin firma"
$copia = "$obra\Mesa-firma-propia.exe"; Copy-Item $inst $copia
$c = New-SelfSignedCertificate -Type CodeSigningCert -Subject "CN=Mesa prueba" -KeyAlgorithm RSA -KeyLength 3072 -CertStoreLocation Cert:\LocalMachine\My -NotAfter (Get-Date).AddDays(1)
foreach ($s in "Root","TrustedPublisher") { $st = New-Object Security.Cryptography.X509Certificates.X509Store $s,"LocalMachine"; $st.Open("ReadWrite"); $st.Add($c); $st.Close() }
$f = Set-AuthenticodeSignature $copia $c -HashAlgorithm SHA256
"== firma propia, instalada como de confianza en el equipo: $($f.Status)"
Probar $copia "3. instalador con firma propia"
foreach ($s in "My","Root","TrustedPublisher") { Remove-Item "Cert:\LocalMachine\$s\$($c.Thumbprint)" -ErrorAction SilentlyContinue }
foreach ($id in $ids) { CiTool.exe --remove-policy $id -json | Out-Null }
"== fin"
