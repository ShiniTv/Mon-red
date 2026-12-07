use std::env;
use std::path::PathBuf;
use std::process::Command;

fn main() {
    println!("cargo:rerun-if-changed=assets/app.rc");
    println!("cargo:rerun-if-changed=assets/mon-red.ico");

    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let out_dir = PathBuf::from(env::var("OUT_DIR").unwrap());
        let res_obj = out_dir.join("mon_red_agent_res.o");

        let status = Command::new("windres")
            .args([
                "-I",
                "assets",
                "-i",
                "assets/app.rc",
                "-o",
                res_obj.to_str().unwrap(),
                "-O",
                "coff",
            ])
            .status();

        match status {
            Ok(s) if s.success() => {
                println!("cargo:rustc-link-arg={}", res_obj.display());
            }
            Ok(s) => {
                println!("cargo:warning=windres salio con codigo {:?}", s.code());
            }
            Err(e) => {
                println!("cargo:warning=No se pudo ejecutar windres para incrustar icono: {}", e);
            }
        }
    }
}
