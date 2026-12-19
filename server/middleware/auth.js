const jwt = require("jsonwebtoken");

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.trim() === "") {
    throw new Error(
      "JWT_SECRET environment variable is not set. Configure it in server/.env."
    );
  }
  return secret;
}

function signAccessToken(user) {
  return jwt.sign(
    {
      userId: user.id,
      role: typeof user.role === "string" ? user.role : "student"
    },
    getJwtSecret(),
    { expiresIn: "1h", algorithm: "HS256" }
  );
}

function authenticateToken(req, res, next) {
  // Missing JWT_SECRET is a server configuration error (500), not an invalid client token (401).
  let secret;
  try {
    secret = getJwtSecret();
  } catch (err) {
    console.error("JWT configuration error:", err.message);
    return res.status(500).json({
      error: "Server authentication configuration error."
    });
  }

  const rawHeader =
    typeof req.headers.authorization === "string" ? req.headers.authorization.trim() : "";
  const match = rawHeader.match(/^Bearer\s+(.+)$/i);

  if (!match) {
    return res.status(401).json({
      error: "Authentication required. Provide a valid Bearer token."
    });
  }

  const token = match[1].trim();
  if (!token) {
    return res.status(401).json({
      error: "Authentication required. Token is missing."
    });
  }

  try {
    // Restrict verification to HS256 to prevent algorithm confusion.
    const decoded = jwt.verify(token, secret, { algorithms: ["HS256"] });
    if (!decoded || typeof decoded !== "object") {
      return res.status(401).json({ error: "Invalid authentication token." });
    }
    req.user = {
      userId: decoded.userId,
      role: typeof decoded.role === "string" ? decoded.role : ""
    };
    return next();
  } catch (err) {
    const message =
      err.name === "TokenExpiredError"
        ? "Session expired. Please log in again."
        : "Invalid authentication token.";
    return res.status(401).json({ error: message });
  }
}

function authorizeRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        error: "Authentication required."
      });
    }

    const userRole = typeof req.user.role === "string" ? req.user.role : "";
    if (!userRole || !allowedRoles.includes(userRole)) {
      return res.status(403).json({
        error: `Forbidden. Requires one of the following roles: ${allowedRoles.join(", ")}.`
      });
    }

    return next();
  };
}

module.exports = {
  getJwtSecret,
  signAccessToken,
  authenticateToken,
  authorizeRole
};
