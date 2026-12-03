using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;

internal static class WindowsSetup
{
    private const string Title = "AGY-MCP FOR CODEX";
    private const string ServerName = "antigravity";
    private const string ServerFile = "plugin/server.mjs";

    [STAThread]
    private static int Main(string[] args)
    {
        bool interactive = args.Length == 0;
        try
        {
            if (args.Length == 2 && args[0] == "--extract")
            {
                ExtractPackage(Path.GetFullPath(args[1]));
                return 0;
            }
            if (!interactive && (args.Length != 1 || args[0] != "--install"))
                throw new ArgumentException("Usage: AGY-MCP setup [--install | --extract NEW_DIRECTORY]");
            return Install(interactive);
        }
        catch (Exception ex)
        {
            if (interactive) MessageBox.Show(ex.Message, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
            else Console.Error.WriteLine(ex.Message);
            return 1;
        }
    }

    private static int Install(bool interactive)
    {
        var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        var version = Assembly.GetExecutingAssembly().GetName().Version.ToString(3);
        var destination = Path.Combine(local, Title, version);
        var server = Path.Combine(destination, "plugin", "server.mjs");
        var node = FindExecutable("node.exe");
        var codex = FindExecutable("codex.exe");
        FindExecutable("git.exe");
        var versionCheck = Run(node, "--version");
        var match = Regex.Match(versionCheck.Output.Trim(), @"^v(\d+)\.");
        int major;
        if (versionCheck.ExitCode != 0 || !match.Success || !Int32.TryParse(match.Groups[1].Value, out major) || major < 24)
            throw new InvalidOperationException("请先安装 Node.js 24 或更新版本。\nInstall Node.js 24 or newer first.");

        var existing = Run(codex, "mcp get " + ServerName);
        var installedHere = existing.ExitCode == 0 && existing.Output.IndexOf(server, StringComparison.OrdinalIgnoreCase) >= 0;
        var conflict = existing.ExitCode == 0 && !installedHere;
        if (!interactive && conflict)
            throw new InvalidOperationException("An existing antigravity MCP entry was found. Use the interactive installer to approve replacing that entry.");
        if (interactive)
        {
            var prompt = "为当前 Windows 用户安装并注册到 Codex？\nInstall and register for this Windows account?\n\n" + destination;
            if (conflict)
                prompt += "\n\n这会替换现有的 antigravity MCP 注册。\nThis will replace the existing antigravity MCP entry.";
            if (MessageBox.Show(prompt, Title, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return 0;
        }

        if (Directory.Exists(destination)) VerifyPackage(destination);
        else ExtractPackage(destination);
        var registration = Run(codex, "mcp add " + ServerName + " -- " + Quote(node) + " " + Quote(server) + " --codex");
        if (registration.ExitCode != 0)
            throw new InvalidOperationException("Codex 注册失败 / Codex registration failed.\n\n" + registration.Output);
        var confirmed = Run(codex, "mcp get " + ServerName);
        if (confirmed.ExitCode != 0 || confirmed.Output.IndexOf(server, StringComparison.OrdinalIgnoreCase) < 0)
            throw new InvalidOperationException("无法确认 Codex 注册 / Could not verify Codex registration.");
        if (interactive)
            MessageBox.Show("安装完成。请在终端运行 agy 完成 Google 登录，然后打开新的本地 Codex 会话。\n\nInstalled. Sign in to agy in a terminal, then open a new local Codex chat.",
                Title, MessageBoxButtons.OK, MessageBoxIcon.Information);
        return 0;
    }

    private static string FindExecutable(string name)
    {
        foreach (var directory in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator))
        {
            var absolute = directory.Trim('"', ' ');
            if (String.IsNullOrEmpty(absolute) || !Path.IsPathRooted(absolute)) continue;
            var candidate = Path.Combine(absolute, name);
            if (File.Exists(candidate)) return Path.GetFullPath(candidate);
        }
        if (name == "codex.exe")
        {
            var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var bin = Path.Combine(local, "OpenAI", "Codex", "bin");
            if (Directory.Exists(bin))
            {
                var versions = new DirectoryInfo(bin).GetDirectories();
                Array.Sort(versions, (left, right) => right.LastWriteTimeUtc.CompareTo(left.LastWriteTimeUtc));
                foreach (var version in versions)
                {
                    var candidate = Path.Combine(version.FullName, name);
                    if (File.Exists(candidate)) return candidate;
                }
            }
        }
        throw new FileNotFoundException("请先安装并确认可在终端使用 / Install and make available in PATH: " + name);
    }

    private static string Quote(string value)
    {
        if (value.IndexOf('"') >= 0) throw new ArgumentException("Invalid executable or file path.");
        return "\"" + value + "\"";
    }

    private sealed class CommandResult
    {
        public int ExitCode;
        public string Output;
    }

    private static CommandResult Run(string program, string arguments)
    {
        var output = new StringBuilder();
        using (var process = new Process())
        {
            process.StartInfo = new ProcessStartInfo(program, arguments) {
                UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true,
            };
            DataReceivedEventHandler capture = (sender, entry) =>
            {
                if (entry.Data != null) lock (output)
                {
                    if (output.Length < 8192) output.AppendLine(entry.Data);
                }
            };
            process.OutputDataReceived += capture;
            process.ErrorDataReceived += capture;
            process.Start();
            process.BeginOutputReadLine();
            process.BeginErrorReadLine();
            if (!process.WaitForExit(20000))
            {
                try { process.Kill(); } catch (InvalidOperationException) { }
                throw new TimeoutException("命令超时 / Command timed out: " + Path.GetFileName(program));
            }
            process.WaitForExit();
            return new CommandResult { ExitCode = process.ExitCode, Output = output.ToString() };
        }
    }

    private static ZipArchive OpenPackage()
    {
        var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("SetupPayload.zip");
        if (stream == null) throw new InvalidOperationException("The installer payload is missing.");
        return new ZipArchive(stream, ZipArchiveMode.Read);
    }

    private static string PackageFile(string directory, ZipArchiveEntry entry)
    {
        var boundary = directory.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        var target = Path.GetFullPath(Path.Combine(boundary, entry.FullName.Replace('/', Path.DirectorySeparatorChar)));
        if (!target.StartsWith(boundary, StringComparison.OrdinalIgnoreCase) || entry.Name.Length == 0)
            throw new InvalidDataException("Unexpected installer payload path.");
        return target;
    }

    private static void ExtractPackage(string destination)
    {
        if (Directory.Exists(destination) || File.Exists(destination)) throw new IOException("Destination already exists: " + destination);
        var parent = Path.GetDirectoryName(destination);
        if (String.IsNullOrEmpty(parent)) throw new IOException("Choose a new directory below an existing drive.");
        Directory.CreateDirectory(parent);
        var staging = Path.Combine(parent, ".setup-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(staging);
        try
        {
            using (var archive = OpenPackage())
            foreach (var entry in archive.Entries)
            {
                var target = PackageFile(staging, entry);
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                using (var input = entry.Open())
                using (var file = new FileStream(target, FileMode.CreateNew)) input.CopyTo(file);
            }
            Directory.Move(staging, destination);
        }
        finally
        {
            var folder = new DirectoryInfo(staging);
            if (folder.Exists && (folder.Attributes & FileAttributes.ReparsePoint) == 0 &&
                String.Equals(folder.Parent.FullName, parent, StringComparison.OrdinalIgnoreCase) &&
                folder.Name.StartsWith(".setup-", StringComparison.Ordinal))
                Directory.Delete(folder.FullName, true);
        }
    }

    private static void VerifyPackage(string directory)
    {
        using (var archive = OpenPackage())
        using (var sha = System.Security.Cryptography.SHA256.Create())
        foreach (var entry in archive.Entries)
        {
            var target = PackageFile(directory, entry);
            using (var existing = File.OpenRead(target))
            using (var bundled = entry.Open())
            {
                if (!Convert.ToBase64String(sha.ComputeHash(existing)).Equals(Convert.ToBase64String(sha.ComputeHash(bundled))))
                    throw new IOException("Existing installation files differ from this release: " + directory);
            }
        }
    }
}
