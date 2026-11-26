' 工程协同台 · 桌面版启动器
' 双击即可：不弹黑窗口，重复双击也不会开第二个实例（程序自己做了单实例）。
Option Explicit

Dim fso, shell, here, root, py, rc
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

here = fso.GetParentFolderName(WScript.ScriptFullName)      ' ...\11.18\desktop
root = fso.GetParentFolderName(here)                        ' ...\11.18

If Not fso.FileExists(here & "\app.py") Then
    MsgBox "没找到 desktop\app.py，请把启动器放在 desktop 文件夹里。", 16, "工程协同台"
    WScript.Quit 1
End If

py = FindPython()
If py = "" Then
    MsgBox "没有找到 Python 运行环境。" & vbCrLf & vbCrLf & _
           "请安装 Python 3.10 以上版本（安装时勾选 Add python.exe to PATH），" & vbCrLf & _
           "或者把本机已有的 Python 目录加入 PATH 后重试。", 48, "工程协同台"
    WScript.Quit 1
End If

shell.CurrentDirectory = root
rc = shell.Run("""" & py & """ -B """ & here & "\app.py""", 0, False)
If rc <> 0 Then
    MsgBox "启动失败（返回码 " & rc & "）。" & vbCrLf & _
           "可以先用命令行运行 python desktop\app.py 看具体报错。", 16, "工程协同台"
End If

' ---------------------------------------------------------------- 找 pythonw
Function FindPython()
    Dim p
    FindPython = ""

    ' 1) PATH 里的 pythonw（标准安装）
    p = OnPath("pythonw.exe")
    If p <> "" Then FindPython = p : Exit Function

    ' 2) py 启动器自带的 pyw（python.org 安装包默认带）
    p = OnPath("pyw.exe")
    If p <> "" Then FindPython = p : Exit Function

    ' 3) 本机 WorkBuddy 自带的隔离环境
    p = ScanVersions(shell.ExpandEnvironmentStrings("%USERPROFILE%") & "\.workbuddy\binaries\python\versions")
    If p <> "" Then FindPython = p : Exit Function

    ' 4) 用户目录下的常规安装位置
    p = ScanFolders(shell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\Programs\Python")
    If p <> "" Then FindPython = p : Exit Function

    ' 5) 系统盘常规安装位置
    p = ScanFolders("C:\Program Files\Python")
    If p <> "" Then FindPython = p : Exit Function
    p = ScanFolders("C:\")
    If p <> "" Then FindPython = p
End Function

' 在 PATH 里找可执行文件（隐藏执行 where）
Function OnPath(exe)
    Dim f, ts, line
    OnPath = ""
    f = shell.ExpandEnvironmentStrings("%TEMP%") & "\edsk_where.txt"
    On Error Resume Next
    shell.Run "cmd /c where " & exe & " > """ & f & """ 2>nul", 0, True
    If Err.Number = 0 Then
        If fso.FileExists(f) Then
            Set ts = fso.OpenTextFile(f, 1)
            If Not ts.AtEndOfStream Then line = Trim(ts.ReadLine())
            ts.Close
            fso.DeleteFile f, True
            If line <> "" Then
                If fso.FileExists(line) Then OnPath = line
            End If
        End If
    End If
    Err.Clear
    On Error GoTo 0
End Function

' 扫描形如 versions\3.13.12\pythonw.exe 的目录
Function ScanVersions(base)
    Dim folder, sub_
    ScanVersions = ""
    If Not fso.FolderExists(base) Then Exit Function
    For Each folder In fso.GetFolder(base).SubFolders
        If fso.FileExists(folder.Path & "\pythonw.exe") Then
            ScanVersions = folder.Path & "\pythonw.exe"
            Exit Function
        End If
    Next
End Function

' 扫描形如 Python313\pythonw.exe 的目录
Function ScanFolders(base)
    Dim folder
    ScanFolders = ""
    If Not fso.FolderExists(base) Then Exit Function
    On Error Resume Next
    For Each folder In fso.GetFolder(base).SubFolders
        If LCase(Left(folder.Name, 6)) = "python" Then
            If fso.FileExists(folder.Path & "\pythonw.exe") Then
                ScanFolders = folder.Path & "\pythonw.exe"
                Exit Function
            End If
        End If
    Next
    Err.Clear
    On Error GoTo 0
End Function
