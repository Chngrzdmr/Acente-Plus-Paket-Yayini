# Bu betik, Acente Plus projesini geliştirme ortamında (development) doğrudan Yönetici yetkileriyle (npm start) başlatır.
# Normal terminalden (yönetici olmayan) bu betiği çalıştırdığınızda, Windows UAC onay penceresi açılır ve projeyi yönetici olarak ayağa kaldırır.

$currentDir = Get-Location
Start-Process powershell -ArgumentList "-NoExit -Command Set-Location -LiteralPath '$currentDir'; npm start" -Verb RunAs
