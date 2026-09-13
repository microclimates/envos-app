# Security

envos-app talks to systems that control physical equipment, so we take reports seriously.

## Reporting a vulnerability

Please **do not open a public issue**. Use GitHub's private reporting instead: on the
[Security tab](https://github.com/microclimates/envos-app/security) choose **Report a
vulnerability**. Include what you found, how to reproduce it, and the envos-app version.

We will acknowledge the report, keep you updated while we investigate, and credit you in the
release notes if you would like.

## Scope

In scope: this package, its CLI, and its templates, for example a way to leak a token, bypass the
declared auth level check, or make a generated project unsafe by default.

Vulnerabilities in EnvOS sites themselves should be reported to Microclimates through the same
private channel; we will route them.

## Supported versions

Security fixes go into the latest minor release.
