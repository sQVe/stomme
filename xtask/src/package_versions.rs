use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use anyhow::Context as _;
use serde_json::Value;

const PIN_FILE: &str = "packages.toml";
const PACKAGES_FOLDER: &str = "packages";
const MANIFEST_FILE: &str = "package.json";

struct Source {
    read: fn(&Path) -> io::Result<String>,
    manifests: fn(&Path) -> io::Result<Vec<PathBuf>>,
}

struct Manifest {
    name: String,
    version: String,
    path: PathBuf,
}

fn repository_source() -> Source {
    Source {
        read: read_text,
        manifests: manifest_paths,
    }
}

fn read_text(path: &Path) -> io::Result<String> {
    fs::read_to_string(path)
}

fn manifest_paths(root: &Path) -> io::Result<Vec<PathBuf>> {
    let folder = root.join(PACKAGES_FOLDER);
    let entries = fs::read_dir(folder)?;
    let mut paths = Vec::new();

    for entry in entries {
        let path = entry?.path().join(MANIFEST_FILE);

        match fs::metadata(&path) {
            Ok(_) => paths.push(path),
            Err(error) if is_missing_manifest(&error) => continue,
            Err(error) => return Err(error),
        }
    }

    Ok(paths)
}

fn is_missing_manifest(error: &io::Error) -> bool {
    matches!(
        error.kind(),
        io::ErrorKind::NotFound | io::ErrorKind::NotADirectory
    )
}

fn check_package_versions(source: &Source, root: &Path) -> anyhow::Result<Vec<String>> {
    let pins = read_pins(source, root)?;
    let manifests = read_manifests(source, root)?;

    Ok(disagreements(&pins, &manifests))
}

fn read_pins(source: &Source, root: &Path) -> anyhow::Result<BTreeMap<String, String>> {
    let path = root.join(PIN_FILE);
    let text =
        (source.read)(&path).with_context(|| format!("Could not read {}", path.display()))?;
    let document = text
        .parse::<toml_edit::DocumentMut>()
        .with_context(|| format!("{} is not valid TOML", path.display()))?;
    let mut pins = BTreeMap::new();

    for (name, item) in document.as_table().iter() {
        let version = item
            .as_str()
            .with_context(|| format!("{name} in {} is not a version string", path.display()))?;

        pins.insert(name.to_string(), version.to_string());
    }

    Ok(pins)
}

fn read_manifests(source: &Source, root: &Path) -> anyhow::Result<Vec<Manifest>> {
    let paths = (source.manifests)(root).with_context(|| {
        format!(
            "Could not list the manifests under {}",
            root.join(PACKAGES_FOLDER).display()
        )
    })?;
    let mut manifests = Vec::new();

    for path in paths {
        let text =
            (source.read)(&path).with_context(|| format!("Could not read {}", path.display()))?;

        manifests.push(read_manifest(root, &path, &text)?);
    }

    Ok(manifests)
}

fn read_manifest(root: &Path, path: &Path, text: &str) -> anyhow::Result<Manifest> {
    let value: Value = serde_json::from_str(text)
        .with_context(|| format!("{} is not valid JSON", path.display()))?;
    let name = value["name"]
        .as_str()
        .with_context(|| format!("{} has no package name", path.display()))?;
    let version = value["version"]
        .as_str()
        .with_context(|| format!("{name} in {} has no version string", path.display()))?;
    let relative = path.strip_prefix(root).unwrap_or(path);

    Ok(Manifest {
        name: name.to_string(),
        version: version.to_string(),
        path: relative.to_path_buf(),
    })
}

fn version_part(part: &str) -> Option<u64> {
    let digits_only = !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit());
    let leading_zero = part.len() > 1 && part.starts_with('0');

    if !digits_only || leading_zero {
        return None;
    }

    part.parse().ok()
}

fn plain_version(version: &str) -> Option<[u64; 3]> {
    let mut parts = version.split('.').map(version_part);
    let major = parts.next()??;
    let minor = parts.next()??;
    let patch = parts.next()??;

    if parts.next().is_some() {
        return None;
    }

    Some([major, minor, patch])
}

// A pin names a version that npm already has, because `stomme init` installs it. A Changesets
// release pull request raises the local version before npm has it, so the pin may trail the local
// version until the binary release moves it. Only plain `major.minor.patch` versions are ordered.
// A prerelease or any other form must match exactly, because no release here uses one.
fn pin_is_valid(pinned: &str, local: &str) -> bool {
    match (plain_version(pinned), plain_version(local)) {
        (Some(pinned), Some(local)) => pinned <= local,
        _ => pinned == local,
    }
}

fn disagreements(pins: &BTreeMap<String, String>, manifests: &[Manifest]) -> Vec<String> {
    let mut failures = Vec::new();

    for manifest in manifests {
        let Some(pinned) = pins.get(&manifest.name) else {
            continue;
        };

        if !pin_is_valid(pinned, &manifest.version) {
            failures.push(format!(
                "{} is pinned to {pinned} in {PIN_FILE}, but {} declares {} and a pin may only trail it",
                manifest.name,
                manifest.path.display(),
                manifest.version
            ));
        }
    }

    failures
}

#[cfg(test)]
mod tests;
