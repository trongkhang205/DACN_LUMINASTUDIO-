param([switch]$LogsOnly, [switch]$SelfTest)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework
$logDir = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\backups\service'))
[xml]$layout = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
 Title="Lumina Studio   •   Giám sát hệ thống" Background="#0B0D17" Foreground="#EFF1FC"
 FontFamily="Segoe UI" FontSize="14" WindowState="Maximized" MinWidth="650" MinHeight="460">
 <Window.Resources>
  <Style TargetType="Button">
   <Setter Property="Background" Value="#28324A"/><Setter Property="Foreground" Value="White"/>
   <Setter Property="Padding" Value="12,5"/><Setter Property="Margin" Value="4,0"/>
   <Setter Property="BorderThickness" Value="0"/>
   <Style.Triggers><Trigger Property="IsMouseOver" Value="True"><Setter Property="Foreground" Value="#101321"/></Trigger></Style.Triggers>
  </Style>
  <Style TargetType="TextBlock"><Setter Property="VerticalAlignment" Value="Center"/></Style>
 </Window.Resources>
 <Grid Margin="14,10">
  <Grid.RowDefinitions>
   <RowDefinition Height="Auto"/><RowDefinition Height="Auto"/><RowDefinition Height="Auto"/>
   <RowDefinition Height="*"/><RowDefinition Height="Auto"/>
  </Grid.RowDefinitions>
  <DockPanel>
   <TextBlock Text="LUMINA" Foreground="#F868B5" FontSize="20" FontWeight="Bold" Margin="0,0,15,0"/>
   <Button Name="Pause" Content="Tạm dừng log"/>
   <Button Name="Toggle" Content="Ẩn thông số"/>
   <Button Name="Group" Content="Xem log hệ thống"/>
   <TextBlock Name="Stamp" TextAlignment="Right" Foreground="#B8C4DF" Text="Đang lấy mẫu…"/>
  </DockPanel>
  <TextBlock Grid.Row="1" Name="Metrics" Foreground="#7CE3CD" Margin="0,8" TextWrapping="Wrap" FontWeight="SemiBold" Text="CPU    —       RAM    —       GPU    —"/>
  <ScrollViewer Grid.Row="2" Name="Summary" MaxHeight="270" HorizontalScrollBarVisibility="Auto" VerticalScrollBarVisibility="Auto">
   <Grid Name="Rows" Background="#151A2B" MinWidth="930">
    <Grid.ColumnDefinitions>
     <ColumnDefinition Width="144"/><ColumnDefinition Width="68"/><ColumnDefinition Width="135"/>
     <ColumnDefinition Width="158"/><ColumnDefinition Width="*"/>
    </Grid.ColumnDefinitions>
   </Grid>
  </ScrollViewer>
  <UniformGrid Name="Logs" Grid.Row="3" Rows="2" Columns="2" Margin="-4,5"/>
  <TextBlock Grid.Row="4" Name="Footer" Foreground="#AAB5D1" TextWrapping="Wrap"/>
 </Grid>
</Window>
"@
$window = [Windows.Markup.XamlReader]::Load([Xml.XmlNodeReader]::new($layout))
$ui = @{}
foreach ($node in $layout.SelectNodes('//*[@Name]')) { $ui[$node.Name] = $window.FindName($node.Name) }
$cells = @{}
foreach ($r in 0..8) {
    $ui.Rows.RowDefinitions.Add([Windows.Controls.RowDefinition]::new())
    foreach ($col in 0..4) {
        $label = [Windows.Controls.TextBlock]::new()
        $label.Margin = '8,3'
        $label.TextTrimming = 'CharacterEllipsis'
        if (!$r) {
            $label.Text = @('DỊCH VỤ','CỔNG','TRẠNG THÁI','PID   /   RAM','CHI TIẾT')[$col]
            $label.Foreground = '#ACBADA'
            $label.FontWeight = 'SemiBold'
            $label.FontSize = 12
        }
        [Windows.Controls.Grid]::SetRow($label,$r)
        [Windows.Controls.Grid]::SetColumn($label,$col)
        [void]$ui.Rows.Children.Add($label)
        $cells["$r,$col"] = $label
    }
}
function Show-LuminaSample($sample) {
    if ($sample.Rows.Count -ne 8) { throw 'Thiếu thông số dịch vụ' }
    $ui.Metrics.Text = "CPU   $($sample.CPU)       RAM   $($sample.RAM)       GPU   $($sample.GPU)"
    $ui.Stamp.Text = "Lần đo   $($sample.Time)"
    foreach ($r in 1..8) {
        $item = $sample.Rows[$r-1]
        $values = @($item.Name,$item.Port,$item.Status,$item.Process,$item.Detail)
        foreach ($col in 0..4) {
            $cell = $cells["$r,$col"]
            if ($cell.Text -ne [string]$values[$col]) {
                $cell.Text = [string]$values[$col]
                $cell.ToolTip = $cell.Text
                if ($col -eq 2) {
                    $cell.Foreground = switch ($cell.Text) {
                        'Đã tắt' { '#FFA0B0' }
                        { $_ -in 'Phản hồi','Đang chạy' } { '#76E4BB' }
                        default { '#F9CA78' }
                    }
                }
            }
        }
    }
}

$panes = foreach ($color in '#8BCCFF','#77E4C0','#FF89C4','#FAD282') {
    $panel = [Windows.Controls.DockPanel]::new()
    $panel.Margin = '4'
    $panel.Background = '#151A2B'
    $title = [Windows.Controls.TextBlock]::new()
    $title.Margin = '9,4'
    $title.Foreground = $color
    $title.FontWeight = 'SemiBold'
    [Windows.Controls.DockPanel]::SetDock($title,'Top')
    [void]$panel.Children.Add($title)
    $box = [Windows.Controls.TextBox]::new()
    $box.IsReadOnly = $true
    $box.Background = '#101525'
    $box.Foreground = '#DFE6F6'
    $box.FontFamily = 'Consolas'
    $box.FontSize = 14
    $box.BorderThickness = '0'
    $box.Padding = '8,3'
    $box.TextWrapping = 'Wrap'
    $box.VerticalScrollBarVisibility = 'Auto'
    [void]$panel.Children.Add($box)
    [void]$ui.Logs.Children.Add($panel)
    @{ Title=$title; Box=$box; Signature=''; Prefix=''; Previous=@{}; History=@() }
}

# Bound disk reads even after a long render. Files are closed before the next tick.
function Read-LuminaTail($file) {
    $stream = [IO.File]::Open($file.FullName,'Open','Read','ReadWrite, Delete')
    try {
        $stream.Position = [math]::Max(0L,$stream.Length-32768L)
        $reader = [IO.StreamReader]::new($stream,[Text.Encoding]::UTF8)
        if ($stream.Position) { $null = $reader.ReadLine() }
        $lines = $reader.ReadToEnd() -split '[\r\n]+' | Where-Object { $_.Trim() } | Select-Object -Last 80
        $lines -replace '\x1B\[[0-9;?]*[A-Za-z]', '' -replace '(?i)((?:authorization|cookie|api[_-]?key|password|token)\s*[:=]\s*).*','$1[ẩn]'
    } finally { $stream.Dispose() }
}

function Merge-LuminaLines($pane, $tag, [string[]]$lines) {
    # Match the suffix still present after a rolling tail. Append new records in poll order.
    $old = $pane.Previous[$tag]
    $overlap = [math]::Min([int]$old.Count,[int]$lines.Count)
    while ($overlap -gt 0) {
        $j = 0
        while ($j -lt $overlap -and $old[$old.Count-$overlap+$j] -ceq $lines[$j]) { $j++ }
        if ($j -eq $overlap) { break }
        $overlap--
    }
    for ($j=$overlap; $j -lt $lines.Count; $j++) { $pane.History += "[$tag] $($lines[$j])" }
    $pane.Previous[$tag] = $lines
}

$view = @{ Paused=$false; System=$false; Run=''; Job=$null; Next=[datetime]::MinValue }
function Update-LuminaLogs {
    if ($view.Paused) { return }
    $registry = Join-Path $logDir 'processes.json'
    if (Test-Path -LiteralPath $registry) {
        try {
            $id = (Get-Content -LiteralPath $registry -Raw -Encoding UTF8 | ConvertFrom-Json).run
            if ($id -match '^[0-9a-f-]{36}$') { $view.Run = $id }
        } catch { return }
    }
    $keys = if ($view.System) { 'ollama','relay','gpu','supervisor' } else { 'web','ai','renderer','worker' }
    $names = if ($view.System) { 'Ollama','GPU Relay','Sự kiện GPU','Supervisor' } else { 'Web · Next.js','AI · Dịch / OCR / TTS','Vẽ truyện · SDXL','Worker · Sản xuất chương' }
    foreach ($i in 0..3) {
        $pane = $panes[$i]
        $key = $keys[$i]
        $prefix = if ($key -eq 'supervisor') { $key } else { "$key-$($view.Run)" }
        $ext = if ($key -eq 'gpu') { 'jsonl' } else { 'out','err' }
        $files = @(foreach ($suffix in $ext) { Get-Item -LiteralPath (Join-Path $logDir "$prefix.$suffix") -ErrorAction SilentlyContinue })
        $sig = $prefix + (($files | ForEach-Object { "$($_.Extension)$($_.Length)/$($_.LastWriteTimeUtc.Ticks)" }) -join ',')
        if ($pane.Signature -eq $sig) { continue }
        if ($pane.Prefix -ne $prefix) {
            $pane.Prefix = $prefix
            $pane.Previous = @{}
            $pane.History = @()
        }
        foreach ($file in ($files | Sort-Object LastWriteTime)) {
            $tag = $file.Extension.Substring(1)
            Merge-LuminaLines $pane $tag @(Read-LuminaTail $file)
        }
        $pane.History = @($pane.History | Select-Object -Last 160)
        $stamp = if ($files) { ($files | Sort-Object LastWriteTime | Select-Object -Last 1).LastWriteTime.ToString('dd/MM HH:mm:ss') } else { '—' }
        $pane.Title.Text = "$($names[$i])    ·    $stamp"
        $text = if ($pane.History.Count) { $pane.History -join [Environment]::NewLine } else { 'Chờ nhật ký…' }
        if ($pane.Box.Text -ne $text) {
            if ($pane.Box.Text.Length -and $text.StartsWith($pane.Box.Text, [StringComparison]::Ordinal)) {
                $pane.Box.AppendText($text.Substring($pane.Box.Text.Length))
            } else { $pane.Box.Text = $text }
            $pane.Box.ScrollToEnd()
        }
        $pane.Signature = $sig
    }
    $ui.Footer.Text = "Nhật ký gần nhất   •   $($view.Run)   •   [err] có thể gồm thông tin khởi động. Đóng bảng vẫn giữ dịch vụ chạy."
}
function Switch-LuminaSummary {
    if ($ui.Summary.Visibility -eq 'Visible') {
        $ui.Summary.Visibility = 'Collapsed'
        $ui.Toggle.Content = 'Hiện thông số'
    } else {
        $ui.Summary.Visibility = 'Visible'
        $ui.Toggle.Content = 'Ẩn thông số'
    }
}
if ($LogsOnly) { Switch-LuminaSummary }
$ui.Toggle.Add_Click({ Switch-LuminaSummary })
$ui.Pause.Add_Click({
    $view.Paused = !$view.Paused
    $ui.Group.IsEnabled = !$view.Paused
    $ui.Pause.Content = if ($view.Paused) { 'Tiếp tục log' } else { 'Tạm dừng log' }
    if ($view.Paused) { $ui.Footer.Text = 'Đã dừng cuộn. Chọn văn bản và nhấn Ctrl+C để sao chép. Dịch vụ vẫn chạy.' }
})
$ui.Group.Add_Click({
    $view.System = !$view.System
    $ui.Group.Content = if ($view.System) { 'Xem log ứng dụng' } else { 'Xem log hệ thống' }
})
$window.Add_SizeChanged({ $ui.Summary.MaxHeight = [math]::Max(95,$window.ActualHeight * 0.39) })

# Health requests run outside the dispatcher, at most one sample at a time.
$collector = [powershell]::Create()
$scriptFile = Join-Path $PSScriptRoot 'lumina_dashboard.ps1'
[void]$collector.AddCommand($scriptFile).AddParameter('Snapshot')
function Update-LuminaMonitor {
    try { Update-LuminaLogs } catch { $ui.Footer.Text = "Chưa đọc được nhật ký. $($_.Exception.Message)" }
    if ($view.Job -and $view.Job.IsCompleted) {
        try { Show-LuminaSample ($collector.EndInvoke($view.Job) | Select-Object -Last 1) }
        catch { $ui.Stamp.Text = 'Lỗi đo, đang thử lại'; $ui.Stamp.ToolTip = $_.Exception.Message }
        finally {
            $collector.Streams.Error.Clear()
            $view.Job = $null
            $view.Next = [datetime]::Now.AddSeconds(3)
        }
    }
    if (!$view.Job -and [datetime]::Now -ge $view.Next) { $view.Job = $collector.BeginInvoke() }
}
$timer = [Windows.Threading.DispatcherTimer]::new()
$timer.Interval = [timespan]::FromMilliseconds(850)
$timer.Add_Tick({ Update-LuminaMonitor })
try {
    if ($SelfTest) {
        $fixture = @{ Previous=@{}; History=@() }
        Merge-LuminaLines $fixture out @('a','b')
        Merge-LuminaLines $fixture err @('c')
        Merge-LuminaLines $fixture out @('b','d')
        Merge-LuminaLines $fixture err @('c')
        if (($fixture.History -join ',') -cne '[out] a,[out] b,[err] c,[out] d') { throw 'Lỗi thứ tự log' }
        Update-LuminaMonitor
        if (!$view.Job.AsyncWaitHandle.WaitOne(22000)) { throw 'Hết giờ lấy mẫu' }
        Update-LuminaMonitor
        if (!$cells['8,0'].Text -or !$panes[0].Title.Text) { throw "Lỗi bảng $($ui.Stamp.ToolTip) $($ui.Footer.Text)" }
        $click = [Windows.Controls.Button]::ClickEvent
        $ui.Pause.RaiseEvent([Windows.RoutedEventArgs]::new($click))
        if (!$view.Paused -or $ui.Group.IsEnabled) { throw 'Không dừng được nhật ký' }
        $ui.Pause.RaiseEvent([Windows.RoutedEventArgs]::new($click))
        $ui.Group.RaiseEvent([Windows.RoutedEventArgs]::new($click))
        Update-LuminaLogs
        if ($panes[3].Title.Text -notlike 'Supervisor*') { throw 'Thiếu nhật ký hệ thống' }
        $ui.Group.RaiseEvent([Windows.RoutedEventArgs]::new($click))
        $ui.Toggle.RaiseEvent([Windows.RoutedEventArgs]::new($click))
        if (($ui.Summary.Visibility -eq 'Visible') -ne [bool]$LogsOnly) { throw 'Lỗi ẩn hiện thông số' }
        $view.Next = [datetime]::MinValue
        $ui.Stamp.Text = ''
        Update-LuminaMonitor
        if (!$view.Job.AsyncWaitHandle.WaitOne(22000)) { throw 'Lỗi đo lần hai' }
        Update-LuminaMonitor
        if ($ui.Stamp.Text -notlike 'Lần đo*') { throw 'Lỗi làm mới' }
        $window.Content.Measure([Windows.Size]::new(1280,720))
        $window.Content.Arrange([Windows.Rect]::new(0,0,1280,720))
        if ($panes[0].Box.ActualHeight -lt 65) { throw 'Ô log quá nhỏ' }
        "PASS   $($ui.Metrics.Text)   8 services / 8 logs"
    } else {
        $timer.Start()
        [void]$window.ShowDialog()
    }
} finally {
    $timer.Stop()
    $collector.Stop()
    $collector.Dispose()
}
