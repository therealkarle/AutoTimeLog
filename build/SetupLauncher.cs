// AutoTiming-Setup.exe: enthält das komplette Release-Paket (AutoTiming.zip als eingebettete Ressource),
// entpackt es in einen Temp-Ordner und startet Setup-AutoTiming.ps1 im selben Konsolenfenster.
// Gebaut mit dem csc.exe des .NET Framework 4 (auf jedem Windows vorhanden), siehe Build-SetupExe.ps1.
using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;

[assembly: AssemblyTitle("AutoTiming Setup")]
[assembly: AssemblyProduct("AutoTiming")]
[assembly: AssemblyDescription("Ersteinrichtung der automatischen Arbeitszeiterfassung im Google Kalender")]

static class SetupLauncher
{
    static int Main(string[] args)
    {
        Console.Title = "AutoTiming Setup";
        string dir = Path.Combine(Path.GetTempPath(), "AutoTiming-Setup-" + Guid.NewGuid().ToString("N").Substring(0, 8));
        try
        {
            Directory.CreateDirectory(dir);
            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("AutoTiming.zip"))
            using (ZipArchive zip = new ZipArchive(s, ZipArchiveMode.Read))
            {
                zip.ExtractToDirectory(dir);
            }
            string[] found = Directory.GetFiles(dir, "Setup-AutoTiming.ps1", SearchOption.AllDirectories);
            if (found.Length == 0) throw new FileNotFoundException("Setup-AutoTiming.ps1 fehlt im Paket.");

            string ps = Path.Combine(Environment.SystemDirectory, @"WindowsPowerShell\v1.0\powershell.exe");
            string extra = string.Join(" ", args);
            ProcessStartInfo psi = new ProcessStartInfo(ps,
                "-NoProfile -ExecutionPolicy Bypass -File \"" + found[0] + "\" " + extra);
            psi.UseShellExecute = false;
            using (Process p = Process.Start(psi))
            {
                p.WaitForExit();
                return p.ExitCode;
            }
        }
        catch (Exception ex)
        {
            Console.ForegroundColor = ConsoleColor.Red;
            Console.WriteLine("AutoTiming Setup konnte nicht starten: " + ex.Message);
            Console.ResetColor();
            Console.WriteLine("Enter zum Schliessen");
            Console.ReadLine();
            return 1;
        }
        finally
        {
            try { Directory.Delete(dir, true); } catch { }
        }
    }
}
