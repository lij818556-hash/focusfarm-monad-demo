using System;
using System.Diagnostics;
using System.IO;

internal static class FocusFarmLauncher
{
    [STAThread]
    private static int Main()
    {
        var root = AppDomain.CurrentDomain.BaseDirectory;
        var electron = Path.Combine(root, "node_modules", "electron", "dist", "electron.exe");
        if (!File.Exists(electron))
        {
            return 2;
        }

        Process.Start(new ProcessStartInfo
        {
            FileName = electron,
            Arguments = ". --state=idle",
            WorkingDirectory = root,
            UseShellExecute = false,
            CreateNoWindow = true
        });
        return 0;
    }
}
