Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")

baseDir = fso.GetParentFolderName(WScript.ScriptFullName)
cfgPath = baseDir & "\config.json"

' Read shadefallDir from config.json (falls back to %USERPROFILE%\Documents\Shadefall).
sfDir = ""
If fso.FileExists(cfgPath) Then
  Set ts = fso.OpenTextFile(cfgPath, 1, False)
  txt = ts.ReadAll
  ts.Close
  Set re = New RegExp
  re.Pattern = """shadefallDir""\s*:\s*""([^""]+)"""
  re.IgnoreCase = True
  Set matches = re.Execute(txt)
  If matches.Count > 0 Then
    sfDir = Replace(matches(0).SubMatches(0), "\\", "\")
  End If
End If

If sfDir = "" Then
  sfDir = sh.ExpandEnvironmentStrings("%USERPROFILE%") & "\Documents\Shadefall"
End If

' Locate the newest shadefall-app-*.exe binary.
sfExe = ""
If fso.FolderExists(sfDir) Then
  Set folder = fso.GetFolder(sfDir)
  For Each f In folder.Files
    nameL = LCase(f.Name)
    If Left(nameL, 14) = "shadefall-app-" And Right(nameL, 4) = ".exe" Then
      If f.Name > sfExe Then sfExe = f.Name
    End If
  Next
End If

If sfExe = "" Then
  MsgBox "Could not find shadefall-app-*.exe in:" & vbCrLf & sfDir & vbCrLf & vbCrLf & "Check shadefallDir in config.json.", vbExclamation, "Shadefall Launcher"
  WScript.Quit 1
End If

' Start Shadefall Companion if it is not already running.
Set wmi = GetObject("winmgmts:\\.\root\cimv2")
Set procs = wmi.ExecQuery("SELECT Name FROM Win32_Process WHERE Name LIKE 'shadefall-app%.exe'")
If procs.Count = 0 Then
  sh.Run """" & sfDir & "\" & sfExe & """", 1, False
End If

' Start party-helper.js in the background (0 = hidden console window).
sh.Run "node """ & baseDir & "\party-helper.js"" --follow-shadefall", 0, False
