# Security

Only the latest code on `main` is supported.

## Reporting a problem

Please report security issues privately through GitHub's **Report a vulnerability** button on this repository's Security tab rather than opening a public issue. You should hear back within a week.

## How the app protects data

- Logins use bcrypt password hashes and a signed, httpOnly, SameSite cookie. Changing a password signs out every other session.
- The API decides who you are from the session only, and checks ownership or friendship on every request for visits, reviews and photos.
- Review comments and photos are visible only to the author, their friends and admins.
- Location is opt-in and stays in the browser; it is never sent to the server.
- The API container isn't exposed directly; only nginx is.
