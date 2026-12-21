---
name: checkout
description: Check out a pull request or branch, get the app running fast, and list the frontend URLs the change touches as clickable links. Use as /checkout 515, /checkout <pr url> or /checkout <branch>.
argument-hint: "[pr number | pr url | branch]"
disable-model-invocation: true
metadata:
  summary: "Check out a PR or branch and get the app running fast."
  blurb: "Lists the frontend URLs the change touches as clickable links, so you can review it in the browser straight away."
---

# Checkout

Arguments: `$ARGUMENTS` (if that was not substituted, use the text after the skill name in the user's message).

- **Target**: a PR number (`515`), a PR URL, or a branch name. None given: use the branch that is checked out.

Fast setup, then links. Do not run tests, lint or type checks, and do not open a browser. Speed matters more than coverage: run independent commands in parallel and skip every step the diff does not need.

## 1. Look

In one parallel batch:

- **Repo overlay**: if the repo has `.claude/skills/checkout/SKILL.md` and it is not this file, read it. It holds the services, ports, commands and how files map to URLs. Its settings win over the defaults here.
- `git status --porcelain`, `git branch --show-current`, `git worktree list`.
- Listeners on the app's ports (`lsof -iTCP -sTCP:LISTEN -P`) with each one's working directory (`lsof -a -p <pid> -d cwd -Fn`).
- For a PR: `gh pr view <target> --json number,title,headRefName,baseRefName,url`.

## 2. Check out

Use the main checkout, unless switching it would get in the way: uncommitted work that overlaps the target's files, or dev servers someone else is using there right now. Then use a worktree, set up as the overlay says. Ask only if it is unclear.

- **Main checkout**: `gh pr checkout <number>` or `git switch <branch>`, then `git pull --ff-only`. Leave uncommitted changes alone; if they block the switch, ask before stashing. Never discard them.
- **Worktree**: reuse one that has the branch, else `git worktree add <dir> <branch>`. Copy the untracked `.env` files from the main checkout.

## 3. Set up

Compare with the base and with the previous checkout: `git diff --name-only origin/<base>...HEAD` and `git diff --name-only HEAD@{1} HEAD`. Then do only what they call for:

- **Dependencies**: a changed lockfile or manifest means one full install with the frozen lockfile. Nothing changed: skip it.
- **Database**: check for pending migrations (always, it is one quick command, and a stale database often looks like a broken login) and run them.
- **Config**: a changed `.env.example` means a new setting; name the missing keys, never invent secrets.
- **Services**: start what is not running, and reload what caches code (an app server like Octane, queue workers) after a backend change. Restart the frontend dev server only after an install or when it runs from another checkout. Run dev servers in the background, wait with an `until curl` loop that has a deadline, and say that a harness background command stops after at most 2 hours.

Done when the API health endpoint and the frontend answer. That is the only check.

## 4. Links

Map the changed frontend files to routes. Use the overlay's mapping; otherwise:

- A file-based route (`app/**/page.tsx`, `pages/**`) is its own URL.
- A component, hook or style: `git grep -l` its import path, and repeat up the importers until you reach pages. Stop after two or three levels; a shared layout change gets a short list of the main pages, marked as such.
- Fill dynamic segments with a real record from the local database when it is one quick query; otherwise leave the placeholder.

## 5. Report

Short:

- Where it is checked out (branch, and the worktree path if one) and what setup ran (installs, migrations, restarts), or "nothing needed".
- Anything that did not come up, with the error.
- The changed frontend URLs as full clickable links (`http://localhost:3000/settings/team`), each with a few words on what changed there.
