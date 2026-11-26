// One-click start for the Engineering Desk host package (工程协同台一键启动).
//
// Double-click: starts the host in the background if it is not running yet, waits until it
// answers, then opens the desktop client on it. If the client cannot start, the default
// browser is opened instead.
//
//   --host-only   start the host and wait until it answers; do not open a window
//   --stop        stop the host that this launcher started
//
// The client is started with its own settings folder and its own single-instance name, so an
// older client that is still running in the tray (and may point at another host) cannot take
// over the window.
//
// Build: csc /target:winexe /codepage:65001 /r:System.Windows.Forms.dll /r:System.Web.Extensions.dll
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

internal static class DeskStart
{
    const string Title = "Engineering Desk 工程协同台";
    const string Marker = "/i18n.js";           // only a host with the language switch serves this
    static readonly int[] Ports = { 49183, 49283, 49383, 49483 };
    static string Root;

    static bool Serves(int port, string path, int timeout)
    {
        try
        {
            var request = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + path);
            request.Timeout = timeout;
            request.ReadWriteTimeout = timeout;
            request.Proxy = null;
            using (var response = (HttpWebResponse)request.GetResponse())
                return response.StatusCode == HttpStatusCode.OK;
        }
        catch (WebException) { return false; }
        catch (IOException) { return false; }
    }

    static bool PortOpen(int port)
    {
        try
        {
            using (var client = new TcpClient())
            {
                IAsyncResult pending = client.BeginConnect("127.0.0.1", port, null, null);
                if (!pending.AsyncWaitHandle.WaitOne(700)) return false;
                client.EndConnect(pending);
                return true;
            }
        }
        catch (SocketException) { return false; }
        catch (ObjectDisposedException) { return false; }
    }

    static string PidFile { get { return Path.Combine(Root, ".host.pid"); } }
    static string LogFile { get { return Path.Combine(Root, "logs", "host-start.log"); } }

    static Process StartHost(int port)
    {
        string python = Path.Combine(Root, "runtime", "python.exe");
        string launch = Path.Combine(Root, "launch.py");
        if (!File.Exists(python) || !File.Exists(launch))
            throw new InvalidOperationException("runtime\\python.exe or launch.py is missing. Extract the whole zip first.\n缺少 runtime\\python.exe 或 launch.py，请完整解压压缩包。");
        Directory.CreateDirectory(Path.GetDirectoryName(LogFile));
        // cmd.exe only redirects the output to a log file; the window stays hidden.
        string command = "/d /s /c \"\"" + python + "\" -E -s -B -X utf8 \"" + launch + "\" --port " + port +
                         " >> \"" + LogFile + "\" 2>&1\"";
        var info = new ProcessStartInfo(Environment.GetEnvironmentVariable("ComSpec") ?? "cmd.exe", command);
        info.WorkingDirectory = Root;
        info.UseShellExecute = false;
        info.CreateNoWindow = true;
        Process process = Process.Start(info);
        File.WriteAllText(PidFile, process.Id.ToString());
        return process;
    }

    static string LogTail()
    {
        try
        {
            string[] lines = File.ReadAllLines(LogFile, Encoding.UTF8);
            int from = Math.Max(0, lines.Length - 6);
            return string.Join("\n", lines, from, lines.Length - from);
        }
        catch (IOException) { return ""; }
    }

    // Returns the port of a host that serves the language switch, starting one when needed.
    static int EnsureHost()
    {
        foreach (int port in Ports)
            if (Serves(port, Marker, 1500)) return port;
        foreach (int port in Ports)
        {
            if (PortOpen(port)) continue;       // taken by an older host or another program
            Process host = StartHost(port);
            DateTime deadline = DateTime.UtcNow.AddSeconds(150);
            while (DateTime.UtcNow < deadline)
            {
                if (Serves(port, Marker, 1500)) return port;
                if (host.HasExited)
                    throw new InvalidOperationException("The host stopped while starting.\n后台启动后退出了。\n\n" + LogTail());
                Thread.Sleep(500);
            }
            throw new InvalidOperationException("The host did not answer within 150 seconds.\n后台在 150 秒内没有响应。\n\n" + LogTail());
        }
        throw new InvalidOperationException("Ports 49183 to 49483 are all in use.\n端口 49183 至 49483 均被占用。");
    }

    static int StopHost()
    {
        int pid;
        if (!File.Exists(PidFile) || !int.TryParse(File.ReadAllText(PidFile).Trim(), out pid)) return 0;
        var info = new ProcessStartInfo("taskkill.exe", "/PID " + pid + " /T /F");
        info.UseShellExecute = false;
        info.CreateNoWindow = true;
        using (Process kill = Process.Start(info)) kill.WaitForExit(15000);
        File.Delete(PidFile);
        return 0;
    }

    static string FindClient()
    {
        foreach (string dir in Directory.GetDirectories(Root))
        {
            string exe = Path.Combine(dir, "EngineeringDesk", "EngineeringDesk.exe");
            if (File.Exists(exe)) return exe;
        }
        return null;
    }

    static void OpenBrowser(string url)
    {
        var info = new ProcessStartInfo(url);
        info.UseShellExecute = true;
        Process.Start(info);
    }

    static void OpenClient(int port)
    {
        string url = "http://127.0.0.1:" + port;
        string exe = FindClient();
        if (exe == null) { OpenBrowser(url + "/"); return; }
        // A settings folder of its own: the saved address of an earlier install is not used.
        string data = Path.Combine(Root, "client-data");
        string folder = Path.Combine(data, "EngineeringDesk");
        string file = Path.Combine(folder, "settings.json");
        Directory.CreateDirectory(folder);
        var json = new JavaScriptSerializer();
        var settings = new Dictionary<string, object>();
        try
        {
            if (File.Exists(file))
                settings = json.Deserialize<Dictionary<string, object>>(File.ReadAllText(file, Encoding.UTF8)) ?? settings;
        }
        catch (ArgumentException) { }
        catch (InvalidOperationException) { }
        settings["server"] = url;
        File.WriteAllText(file, json.Serialize(settings), new UTF8Encoding(false));

        var info = new ProcessStartInfo(exe);
        info.WorkingDirectory = Path.GetDirectoryName(exe);
        info.UseShellExecute = false;
        info.EnvironmentVariables["APPDATA"] = data;
        info.EnvironmentVariables["DESK_MUTEX"] = "Local\\EngineeringDeskOneClick";
        try
        {
            using (Process client = Process.Start(info))
            {
                // The client exits at once when it cannot start (for example without WebView2).
                if (client.WaitForExit(7000) && client.ExitCode != 0) OpenBrowser(url + "/");
            }
        }
        catch (System.ComponentModel.Win32Exception) { OpenBrowser(url + "/"); }
    }

    [STAThread]
    static int Main(string[] args)
    {
        Root = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        string mode = args.Length > 0 ? args[0] : "";
        try
        {
            if (mode == "--stop") return StopHost();
            int port = EnsureHost();
            if (mode == "--host-only")
            {
                Directory.CreateDirectory(Path.Combine(Root, "logs"));
                File.WriteAllText(Path.Combine(Root, "logs", "host-port.txt"), port.ToString());
                return 0;
            }
            OpenClient(port);
            return 0;
        }
        catch (Exception error)
        {
            if (mode == "--host-only" || mode == "--stop")
            {
                try
                {
                    Directory.CreateDirectory(Path.Combine(Root, "logs"));
                    File.WriteAllText(Path.Combine(Root, "logs", "launcher-error.txt"), error.ToString(), Encoding.UTF8);
                }
                catch (IOException) { }
                return 1;
            }
            MessageBox.Show("Engineering Desk could not be opened.\n无法打开工程协同台。\n\n" + error.Message,
                            Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}
