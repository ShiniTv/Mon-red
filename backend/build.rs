use std::env;
use std::path::{Path, PathBuf};
use std::process::Command;

fn find_rc() -> Option<PathBuf> {
    if Command::new("rc").arg("/?").output().is_ok() {
        return Some(PathBuf::from("rc"));
    }
    let kits = Path::new(r"C:\Program Files (x86)\Windows Kits\10\bin");
    let mut found = Vec::new();
    if let Ok(entries) = std::fs::read_dir(kits) {
        for entry in entries.flatten() {
            let candidate = entry.path().join("x64").join("rc.exe");
            if candidate.is_file() {
                found.push(candidate);
            }
        }
    }
    found.sort();
    found.pop()
}

fn main() {
    println!("cargo:rerun-if-changed=assets/app.rc");
    println!("cargo:rerun-if-changed=assets/mon-red.ico");

    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }

    let out_dir = PathBuf::from(env::var("OUT_DIR").unwrap());
    let manifest = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let assets = manifest.join("assets");

    let windres = Command::new("windres")
        .args([
            "-I",
            assets.to_str().unwrap(),
            "-i",
            assets.join("app.rc").to_str().unwrap(),
            "-o",
            out_dir.join("mon_red_res.o").to_str().unwrap(),
            "-O",
            "coff",
        ])
        .status();

    if matches!(windres, Ok(status) if status.success()) {
        println!(
            "cargo:rustc-link-arg={}",
            out_dir.join("mon_red_res.o").display()
        );
        return;
    }

    let Some(rc) = find_rc() else {
        println!("cargo:warning=No se encontro windres ni rc.exe para incrustar el icono");
        return;
    };

    let res = out_dir.join("mon-red.res");
    let status = Command::new(&rc)
        .current_dir(&assets)
        .args([
            "/nologo",
            "/fo",
            res.to_str().unwrap(),
            "app.rc",
        ])
        .status();

    match status {
        Ok(s) if s.success() => {
            println!("cargo:rustc-link-arg={}", res.display());
        }
        Ok(s) => {
            println!("cargo:warning=rc.exe salio con codigo {:?}", s.code());
        }
        Err(e) => {
            println!("cargo:warning=No se pudo ejecutar rc.exe: {}", e);
        }
    }
}
