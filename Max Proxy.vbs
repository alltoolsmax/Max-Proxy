' Max Proxy: start without a console window.
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = dir
On Error Resume Next
rc = sh.Run("cmd /c where node", 0, True)
On Error GoTo 0
If rc <> 0 Then
  If MsgBox("Max Proxy needs Node.js (free). Open nodejs.org to download it now?", vbYesNo + vbExclamation, "Max Proxy") = vbYes Then sh.Run "https://nodejs.org/"
  WScript.Quit 1
End If
sh.Run "node """ & dir & "\server.js""", 0, False
