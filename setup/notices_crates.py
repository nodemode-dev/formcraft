import glob
import json
import os
import subprocess
import tomllib
from typing import Dict, List, Optional, Tuple

ROOT_CRATE = "formcraft"
LICENCE_PREFIXES = ("LICENSE", "LICENCE", "COPYING", "NOTICE", "COPYRIGHT", "UNLICENSE", "AUTHORS")
Crate = Tuple[str, str]
VENDORED = os.path.join(os.path.dirname(os.path.abspath(__file__)), "licence_texts", "crate")
SOURCE_FILE = "SOURCE.txt"


def locked_crates(tauri_dir: str, root_crate: str = ROOT_CRATE) -> List[Crate]:
    with open(os.path.join(tauri_dir, "Cargo.lock"), "rb") as handle:
        packages = tomllib.load(handle)["package"]
    versions: Dict[str, List[str]] = {}
    for package in packages:
        versions.setdefault(package["name"], []).append(package["version"])
    by_key = {(p["name"], p["version"]): p for p in packages}
    root = next(p for p in packages if p["name"] == root_crate)
    seen, queue = set(), [(root["name"], root["version"])]
    while queue:
        key = queue.pop()
        for spec in by_key[key].get("dependencies", []):
            dep = _dependency(spec, versions)
            if dep not in seen:
                seen.add(dep)
                queue.append(dep)
    return sorted(crate for crate in seen if "source" in by_key[crate])


def _dependency(spec: str, versions: Dict[str, List[str]]) -> Crate:
    parts = spec.split(" ")
    if len(parts) >= 2:
        return parts[0], parts[1]
    return parts[0], versions[parts[0]][0]


def cargo_metadata(tauri_dir: str, offline: bool) -> Dict[Crate, dict]:
    cargo = os.environ.get("CARGO", "cargo")
    command = [cargo, "metadata", "--format-version", "1", "--locked"] + (["--offline"] if offline else [])
    try:
        done = subprocess.run(command, cwd=tauri_dir, capture_output=True, text=True, check=True, timeout=900)
    except (OSError, subprocess.SubprocessError):
        return {}
    return {(p["name"], p["version"]): p for p in json.loads(done.stdout)["packages"]}


def _registry_manifest(crate: Crate) -> Optional[str]:
    homes = os.environ.get("CARGO_HOME", os.path.join(os.path.expanduser("~"), ".cargo")).split(os.pathsep)
    for home in filter(None, homes):
        found = glob.glob(os.path.join(home, "registry", "src", "*", f"{crate[0]}-{crate[1]}", "Cargo.toml"))
        if found:
            return found[0]
    return None


def _from_manifest(path: str) -> dict:
    with open(path, "rb") as handle:
        package = tomllib.load(handle).get("package", {})
    return {"license": package.get("license"), "license_file": package.get("license-file"),
            "repository": package.get("repository"), "manifest_path": path}


def describe(crate: Crate, metadata: Dict[Crate, dict]) -> dict:
    meta = metadata.get(crate)
    if meta is None:
        manifest = _registry_manifest(crate)
        meta = _from_manifest(manifest) if manifest else {}
    folder = os.path.dirname(meta["manifest_path"]) if meta.get("manifest_path") else None
    files = _licence_files(folder, meta.get("license_file")) if folder and os.path.isdir(folder) else []
    state = "files" if files else ("no-files" if folder and os.path.isdir(folder) else "missing")
    vendored = vendored_texts(crate) if not files else None
    return {
        "licence": meta.get("license") or ("see licence file" if meta.get("license_file") else "unknown here"),
        "source": meta.get("repository") or f"https://crates.io/crates/{crate[0]}/{crate[1]}",
        "files": vendored[0] if vendored else files,
        "state": "vendored" if vendored else state,
        "note": vendored[1] if vendored else "",
    }


def vendored_texts(crate: Crate, root: str = VENDORED) -> Optional[Tuple[List[Tuple[str, str]], str]]:
    """Licence texts kept in setup/licence_texts for a crate published without any, with a note naming their source."""
    folder = os.path.join(root, f"{crate[0]}-{crate[1]}")
    source_path = os.path.join(folder, SOURCE_FILE)
    if not os.path.isfile(source_path):
        return None
    names = sorted(n for n in os.listdir(folder) if n != SOURCE_FILE and os.path.isfile(os.path.join(folder, n)))
    if not names:
        return None
    files = []
    for name in [*names, SOURCE_FILE]:
        with open(os.path.join(folder, name), "r", encoding="utf-8") as handle:
            files.append((name, handle.read()))
    return files, vendored_note(files[-1][1])


def vendored_note(source: str) -> str:
    lines = [line.strip() for line in source.splitlines()]
    lead = "The published crate carries no licence file; the text below is kept in setup/licence_texts and is "
    if lines and lines[0].startswith("reconstructed"):
        standard = next((line.split(": ", 1)[1] for line in lines if line.startswith("Standard text: ")), "the SPDX list")
        return lead + f"{lines[0]} ({standard}); no licence file exists upstream. SOURCE.txt below gives the details."
    repo = next((line.split(": ", 1)[1] for line in lines if line.startswith("Repository: ")), "its repository")
    refs = [line.split(": ", 1)[1] for line in lines if line.startswith("Ref: ")]
    later = f", with texts added upstream later at {refs[1]}" if len(refs) > 1 else ""
    ref = refs[0] if refs else "an unrecorded ref"
    return lead + f"the upstream licence text from {repo} at {ref}{later}. SOURCE.txt below names each file."


def _licence_files(folder: str, named: Optional[str]) -> List[Tuple[str, str]]:
    names = sorted(name for name in os.listdir(folder) if name.upper().startswith(LICENCE_PREFIXES)
                   and os.path.isfile(os.path.join(folder, name)))
    if named and named not in names and os.path.isfile(os.path.join(folder, named)):
        names.append(named)
    files = []
    for name in names:
        with open(os.path.join(folder, name), "r", encoding="utf-8", errors="replace") as handle:
            files.append((name, handle.read()))
    return files
