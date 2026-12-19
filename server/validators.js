const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STRONG_PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;

const MAX_EMAIL_LENGTH = 254;
// bcrypt silently truncates inputs longer than 72 UTF-8 bytes.
const MAX_REGISTER_PASSWORD_BYTES = 72;
const MAX_LOGIN_PASSWORD_LENGTH = 128;
const MAX_TITLE_LENGTH = 255;
const MAX_CATEGORY_LENGTH = 100;
const MAX_DESCRIPTION_LENGTH = 5000;

function isPlainObject(body) {
  return Boolean(body && typeof body === "object" && !Array.isArray(body));
}

function parsePositiveIntId(rawId) {
  if (typeof rawId === "number" && Number.isInteger(rawId) && rawId > 0) {
    return rawId;
  }
  if (typeof rawId === "string" && /^\d+$/.test(rawId.trim())) {
    const parsed = Number(rawId.trim());
    if (Number.isSafeInteger(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return null;
}

function validateRegisterInput(body) {
  if (!isPlainObject(body)) {
    return { error: "Invalid request body." };
  }

  const username = typeof body.username === "string" ? body.username.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (!username || username.length < 2 || username.length > 50) {
    return { error: "Username is required and must be between 2 and 50 characters." };
  }

  if (!email || !EMAIL_REGEX.test(email)) {
    return { error: "A valid email address is required." };
  }

  if (email.length > MAX_EMAIL_LENGTH) {
    return { error: `Email address must be at most ${MAX_EMAIL_LENGTH} characters.` };
  }

  if (!STRONG_PASSWORD_REGEX.test(password)) {
    return {
      error:
        "Password must be at least 8 characters and include uppercase, lowercase, and a number."
    };
  }

  if (Buffer.byteLength(password, "utf8") > MAX_REGISTER_PASSWORD_BYTES) {
    return {
      error: `Password must be at most ${MAX_REGISTER_PASSWORD_BYTES} bytes in UTF-8.`
    };
  }

  return {
    data: {
      username,
      email,
      password
    }
  };
}

function validateLoginInput(body) {
  if (!isPlainObject(body)) {
    return { error: "Invalid request body." };
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (!email || !EMAIL_REGEX.test(email)) {
    return { error: "A valid email address is required." };
  }

  if (email.length > MAX_EMAIL_LENGTH) {
    return { error: `Email address must be at most ${MAX_EMAIL_LENGTH} characters.` };
  }

  if (!password) {
    return { error: "Password is required." };
  }

  if (password.length > MAX_LOGIN_PASSWORD_LENGTH) {
    return {
      error: `Password must be at most ${MAX_LOGIN_PASSWORD_LENGTH} characters.`
    };
  }

  return {
    data: {
      email,
      password
    }
  };
}

function validateCreateResource(body) {
  if (!isPlainObject(body)) {
    return { error: "Invalid request body." };
  }

  if (typeof body.title !== "string" || body.title.trim() === "") {
    return { error: "Title is required." };
  }

  const title = body.title.trim();
  if (title.length > MAX_TITLE_LENGTH) {
    return { error: `Title must be at most ${MAX_TITLE_LENGTH} characters.` };
  }

  const category =
    typeof body.category === "string" && body.category.trim() !== ""
      ? body.category.trim()
      : "General";

  if (category.length > MAX_CATEGORY_LENGTH) {
    return { error: `Category must be at most ${MAX_CATEGORY_LENGTH} characters.` };
  }

  const description =
    typeof body.description === "string" && body.description.trim() !== ""
      ? body.description.trim()
      : "No description provided.";

  if (description.length > MAX_DESCRIPTION_LENGTH) {
    return {
      error: `Description must be at most ${MAX_DESCRIPTION_LENGTH} characters.`
    };
  }

  return {
    data: {
      title,
      category,
      description
    }
  };
}

function validateUpdateResource(body) {
  if (!isPlainObject(body)) {
    return { error: "Invalid request body." };
  }

  const updates = {};

  if (body.title !== undefined) {
    if (typeof body.title !== "string" || body.title.trim() === "") {
      return { error: "Title must be a non-empty string." };
    }
    if (body.title.trim().length > MAX_TITLE_LENGTH) {
      return { error: `Title must be at most ${MAX_TITLE_LENGTH} characters.` };
    }
    updates.title = body.title.trim();
  }

  if (body.category !== undefined) {
    if (typeof body.category !== "string" || body.category.trim() === "") {
      return { error: "Category must be a non-empty string." };
    }
    if (body.category.trim().length > MAX_CATEGORY_LENGTH) {
      return { error: `Category must be at most ${MAX_CATEGORY_LENGTH} characters.` };
    }
    updates.category = body.category.trim();
  }

  if (body.description !== undefined) {
    if (typeof body.description !== "string" || body.description.trim() === "") {
      return { error: "Description must be a non-empty string." };
    }
    if (body.description.trim().length > MAX_DESCRIPTION_LENGTH) {
      return {
        error: `Description must be at most ${MAX_DESCRIPTION_LENGTH} characters.`
      };
    }
    updates.description = body.description.trim();
  }

  if (Object.keys(updates).length === 0) {
    return {
      error: "Provide at least one field to update (title, category, or description)."
    };
  }

  return { updates };
}

function validateReplaceResource(body) {
  if (!isPlainObject(body)) {
    return { error: "Invalid request body." };
  }

  if (typeof body.title !== "string" || body.title.trim() === "") {
    return { error: "Title is required and must be a non-empty string." };
  }
  const title = body.title.trim();
  if (title.length > MAX_TITLE_LENGTH) {
    return { error: `Title must be at most ${MAX_TITLE_LENGTH} characters.` };
  }

  if (typeof body.category !== "string" || body.category.trim() === "") {
    return { error: "Category is required and must be a non-empty string." };
  }
  const category = body.category.trim();
  if (category.length > MAX_CATEGORY_LENGTH) {
    return { error: `Category must be at most ${MAX_CATEGORY_LENGTH} characters.` };
  }

  if (typeof body.description !== "string" || body.description.trim() === "") {
    return { error: "Description is required and must be a non-empty string." };
  }
  const description = body.description.trim();
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    return {
      error: `Description must be at most ${MAX_DESCRIPTION_LENGTH} characters.`
    };
  }

  return {
    data: {
      title,
      category,
      description
    }
  };
}

module.exports = {
  parsePositiveIntId,
  validateRegisterInput,
  validateLoginInput,
  validateCreateResource,
  validateUpdateResource,
  validateReplaceResource
};
