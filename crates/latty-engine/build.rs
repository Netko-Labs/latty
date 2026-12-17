//! Links the libghostty-vt that `bun run libghostty` built for this target,
//! or the one in `LIBGHOSTTY_VT_PREFIX` (a `lib/` and an `include/`).

use std::path::PathBuf;

fn main() {
    println!("cargo:rerun-if-env-changed=LIBGHOSTTY_VT_PREFIX");
    let prefix = std::env::var_os("LIBGHOSTTY_VT_PREFIX").map_or_else(built, PathBuf::from);
    let archive = prefix.join("lib/libghostty-vt.a");
    println!("cargo:rerun-if-changed={}", archive.display());
    assert!(
        archive.is_file(),
        "{} is missing: run `bun run libghostty`",
        archive.display()
    );
    // Alone in its folder: macOS's linker takes a .dylib beside it over the archive.
    let out = PathBuf::from(std::env::var_os("OUT_DIR").unwrap_or_default());
    std::fs::copy(&archive, out.join("libghostty-vt.a")).expect("OUT_DIR is writable");
    println!("cargo:rustc-link-search=native={}", out.display());
    println!("cargo:rustc-link-lib=static=ghostty-vt");
    // The tests read the headers (src/ghostty/tests.rs).
    println!(
        "cargo:rustc-env=LIBGHOSTTY_VT_INCLUDE={}",
        prefix.join("include").display()
    );
}

fn built() -> PathBuf {
    let var = |name| std::env::var(name).unwrap_or_default();
    PathBuf::from(var("CARGO_MANIFEST_DIR"))
        .join("../../.deps/libghostty-vt")
        .join(format!(
            "{}-{}",
            var("CARGO_CFG_TARGET_ARCH"),
            var("CARGO_CFG_TARGET_OS")
        ))
}
