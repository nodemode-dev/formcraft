# Security policy

## Supported versions

Security fixes go into the newest release. Please update before reporting, and
check whether the problem is still there.

| Version | Supported |
| --- | --- |
| 0.8.x (latest release) | Yes |
| Anything older | No |

## Reporting a vulnerability

**Do not open a public issue for a security problem.** Use GitHub's private
reporting instead: on the repository's **Security** tab, choose **Report a
vulnerability**. Include what you found, the steps to reproduce it, the version and
platform, and what an attacker could do with it.

You can expect an acknowledgement within a week. We will keep you informed while it
is fixed and credit you in the release notes, unless you would rather not be named.

## What counts

FormCraft runs on your own machine, so the things that matter most are the ways
something outside it could get in:

- **The engine** binds to loopback (127.0.0.1). Anything that makes it reachable
  from another machine without the person turning that on, or that gets a request
  past its check of the client address, the Host header and the Origin.
- **The window**: script running in the page that the Content Security Policy the
  engine serves should have refused, or the page being framed.
- **Provider keys** (fal and World Labs) kept in the system password store, or in a
  file only you can read where there is none: anything that leaks them, or that
  sends them anywhere but the provider they belong to.
- **Agents** (the MCP server): an outside agent doing anything while Agents is off
  in Preferences, or reading or changing keys, settings or agent permissions at
  all. Agents are off until the person allows them in the window.
- **Downloads**: the ffmpeg build the engine fetches at first start being installed
  without its checksums matching.
- **Files**: importing or opening projects (`.fcrft`), media or archives in a way
  that writes outside where it should.

Bugs that need someone to already control your machine, or to run a modified build
of FormCraft, are ordinary bugs: please open an issue for those.
