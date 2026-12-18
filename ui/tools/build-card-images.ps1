# Generate card-sized JPEGs from the repository's local UNESCO photographs.
Add-Type -AssemblyName System.Drawing
$ErrorActionPreference = 'Stop'
$root = Join-Path $PSScriptRoot '../public/unesco'
$out = Join-Path $root 'cards'
New-Item -ItemType Directory -Path $out -Force | Out-Null
foreach ($file in Get-ChildItem -Path $root -Filter '*.jpg' -File) {
    $source = [Drawing.Image]::FromFile($file.FullName)
    try {
        $width = [Math]::Min(500, $source.Width)
        $height = [Math]::Max(1, [int]($source.Height * $width / $source.Width))
        $card = [Drawing.Bitmap]::new($width, $height)
        $graphics = [Drawing.Graphics]::FromImage($card)
        try {
            $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $graphics.DrawImage($source, 0, 0, $width, $height)
            $card.Save((Join-Path $out $file.Name), [Drawing.Imaging.ImageFormat]::Jpeg)
        } finally {
            $graphics.Dispose()
            $card.Dispose()
        }
    } finally { $source.Dispose() }
}
