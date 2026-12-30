use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

/// 预压缩内嵌前端静态资源：构建期生成 brotli/gzip，运行期零 CPU 直接返回。
fn compress_ui_asset(ui_dir: &Path, out_dir: &Path, name: &str) {
    let src = ui_dir.join(name);
    let Ok(bytes) = fs::read(&src) else {
        return;
    };
    let mut br = Vec::with_capacity(bytes.len() / 2);
    {
        let mut writer = brotli::CompressorWriter::new(&mut br, 4096, 9, 22);
        writer.write_all(&bytes).expect("brotli compress failed");
        writer.flush().expect("brotli flush failed");
    }
    fs::write(out_dir.join(format!("{name}.br")), br).expect("write brotli asset failed");

    let mut encoder = flate2::write::GzEncoder::new(Vec::with_capacity(bytes.len() / 2), flate2::Compression::new(9));
    encoder.write_all(&bytes).expect("gzip compress failed");
    let gz = encoder.finish().expect("gzip finish failed");
    fs::write(out_dir.join(format!("{name}.gz")), gz).expect("write gzip asset failed");
}

fn main() {
    println!("cargo:rerun-if-changed=rust/assets/icon.ico");
    println!("cargo:rerun-if-changed=rust/assets/app.rc");
    for name in ["renderer.js", "renderer.css", "favicon.svg"] {
        println!("cargo:rerun-if-changed=ui/{name}");
    }

    let manifest_dir = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let out_dir = PathBuf::from(std::env::var("OUT_DIR").unwrap());
    let ui_dir = manifest_dir.join("ui");
    for name in ["renderer.js", "renderer.css", "favicon.svg"] {
        compress_ui_asset(&ui_dir, &out_dir, name);
    }

    #[cfg(target_os = "windows")]
    {
        let assets_dir = manifest_dir.join("rust").join("assets");
        let out_obj = out_dir.join("app_res.o");

        let status = std::process::Command::new("windres")
            .current_dir(&assets_dir)
            .arg("app.rc")
            .arg("-O")
            .arg("coff")
            .arg("-o")
            .arg(&out_obj)
            .status();

        if let Ok(s) = status {
            if s.success() {
                println!("cargo:rustc-link-arg={}", out_obj.display());
            }
        }
    }
}
