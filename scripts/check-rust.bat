@echo off
setlocal
where rustup >nul 2>&1 || goto :missing
where cargo >nul 2>&1 || goto :missing
rustc -vV | findstr /C:"host: x86_64-pc-windows-msvc" >nul || goto :missing
cargo --version || goto :missing
where cl.exe >nul 2>&1 && exit /b 0
set "vswhere=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
if exist "%vswhere%" (
    "%vswhere%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath | findstr . >nul
    if errorlevel 1 goto :missing
)
exit /b 0
:missing
echo ERROR: Install rustup with Cargo and the Visual Studio C++ build tools for Windows x64.
echo The Rust version is pinned in rust-toolchain.toml.
exit /b 1
