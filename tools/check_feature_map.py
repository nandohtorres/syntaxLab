"""Check that docs/feature-map.md exists and points at real files.

Usage (from anywhere inside the repo):

    python tools/check_feature_map.py
        Fails (exit 1) if docs/feature-map.md is missing, or if any path in
        backticks in a table's Code or Proof column does not exist.

    python tools/check_feature_map.py --base origin/develop
        Also compares the current HEAD with the base ref. If files changed
        under paths listed in the Code column but docs/feature-map.md did not
        change, prints a WARNING. Warnings never fail the run (exit 0).

        To silence the warning, write "Feature map: no change needed" in the
        pull request description (passed in through the PR_BODY environment
        variable), in a commit message in the range, or pass --no-change-needed.

Python 3 standard library only.
"""

import argparse
import os
import re
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
MAP_RELATIVE_PATH = "docs/feature-map.md"
CHECKED_COLUMNS = ("code", "proof")
NO_CHANGE_PHRASE = "feature map: no change needed"
BACKTICK_PATTERN = re.compile(r"`([^`]+)`")


def split_table_row(line: str) -> list[str]:
    return [cell.strip() for cell in line.strip().strip("|").split("|")]


def is_separator_row(cells: list[str]) -> bool:
    return all(re.fullmatch(r":?-{3,}:?", cell) for cell in cells if cell)


def collect_column_paths(map_text: str) -> dict[str, list[tuple[int, str]]]:
    """Return {column_name: [(line_number, path), ...]} for the checked columns."""
    paths_by_column = {column: [] for column in CHECKED_COLUMNS}
    column_indexes = {}
    for line_number, line in enumerate(map_text.splitlines(), start=1):
        if not line.lstrip().startswith("|"):
            column_indexes = {}
            continue
        cells = split_table_row(line)
        lowered = [cell.lower() for cell in cells]
        if "feature" in lowered and any(column in lowered for column in CHECKED_COLUMNS):
            column_indexes = {column: lowered.index(column) for column in CHECKED_COLUMNS if column in lowered}
            continue
        if is_separator_row(cells):
            continue
        for column, index in column_indexes.items():
            if index < len(cells):
                for path in BACKTICK_PATTERN.findall(cells[index]):
                    paths_by_column[column].append((line_number, path.strip()))
    return paths_by_column


def find_missing_paths(paths_by_column: dict[str, list[tuple[int, str]]]) -> list[str]:
    missing = []
    for column, entries in paths_by_column.items():
        for line_number, path in entries:
            if not (REPO_ROOT / path).exists():
                missing.append(f"  line {line_number} ({column} column): `{path}` does not exist")
    return missing


def run_git(*arguments: str) -> str:
    result = subprocess.run(["git", *arguments], cwd=REPO_ROOT, capture_output=True, text=True, check=True)
    return result.stdout


def no_change_needed_was_declared(base_ref: str, flag_given: bool) -> bool:
    if flag_given or NO_CHANGE_PHRASE in os.environ.get("PR_BODY", "").lower():
        return True
    commit_messages = run_git("log", "--format=%B", f"{base_ref}...HEAD")
    return NO_CHANGE_PHRASE in commit_messages.lower()


def warn_if_map_is_stale(base_ref: str, code_paths: set[str], flag_given: bool) -> None:
    changed_files = run_git("diff", "--name-only", f"{base_ref}...HEAD").splitlines()
    if MAP_RELATIVE_PATH in changed_files:
        print(f"Feature map changed alongside the code (base {base_ref}).")
        return
    mapped_changes = sorted({
        changed for changed in changed_files
        for mapped in code_paths
        if changed == mapped or changed.startswith(mapped.rstrip("/") + "/")
    })
    if not mapped_changes:
        print(f"No mapped feature code changed since {base_ref}.")
        return
    if no_change_needed_was_declared(base_ref, flag_given):
        print("Mapped code changed; 'Feature map: no change needed' was declared.")
        return
    print(f"WARNING: these mapped files changed since {base_ref}, but {MAP_RELATIVE_PATH} did not:")
    for changed in mapped_changes:
        print(f"  {changed}")
    print("Update the matching row, or write 'Feature map: no change needed' in the PR description.")


def main() -> int:
    parser = argparse.ArgumentParser(description="Check docs/feature-map.md.")
    parser.add_argument("--base", help="git ref to compare against, e.g. origin/develop")
    parser.add_argument("--no-change-needed", action="store_true", help="silence the stale-map warning")
    arguments = parser.parse_args()

    map_path = REPO_ROOT / MAP_RELATIVE_PATH
    if not map_path.is_file():
        print(f"FAIL: {MAP_RELATIVE_PATH} is missing.")
        return 1

    paths_by_column = collect_column_paths(map_path.read_text(encoding="utf-8"))
    checked_count = sum(len(entries) for entries in paths_by_column.values())
    missing = find_missing_paths(paths_by_column)
    if missing:
        print(f"FAIL: {len(missing)} path(s) in {MAP_RELATIVE_PATH} do not exist:")
        print("\n".join(missing))
        return 1
    print(f"OK: {checked_count} path(s) in the Code and Proof columns exist.")

    if arguments.base:
        code_paths = {path for _, path in paths_by_column["code"]}
        try:
            warn_if_map_is_stale(arguments.base, code_paths, arguments.no_change_needed)
        except subprocess.CalledProcessError as error:
            print(f"WARNING: could not compare with {arguments.base}: {error.stderr.strip()}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
