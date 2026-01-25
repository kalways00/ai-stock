// ========== 사용자 인증 API ==========

import { Hono } from "hono";
import type { Env, UserData, FavoriteItem } from "../types";
import { hashPassword, verifyUserSession, createUserSession } from "../helpers";

const auth = new Hono<{ Bindings: Env }>();

// 회원가입
auth.post("/signup", async (c) => {
  try {
    const { email, password, name } = await c.req.json();

    if (!email || !password) {
      return c.json({ error: "이메일과 비밀번호를 입력해주세요" }, 400);
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return c.json({ error: "유효한 이메일 형식이 아닙니다" }, 400);
    }

    if (password.length < 4) {
      return c.json({ error: "비밀번호는 4자 이상이어야 합니다" }, 400);
    }

    const existingUser = await c.env.PICKS_KV.get(`user:${email}`, "json");
    if (existingUser) {
      return c.json({ error: "이미 가입된 이메일입니다" }, 400);
    }

    const hashedPassword = await hashPassword(password);

    const userData: UserData = {
      email,
      password: hashedPassword,
      name: name || email.split("@")[0],
      createdAt: new Date().toISOString(),
    };

    await c.env.PICKS_KV.put(`user:${email}`, JSON.stringify(userData));
    await c.env.PICKS_KV.put(`favorites:${email}`, JSON.stringify([]));

    const token = await createUserSession(c.env.PICKS_KV, email);

    return c.json({
      success: true,
      token,
      user: { email, name: userData.name },
    });
  } catch (error) {
    console.error("Signup Error:", error);
    return c.json({ error: "회원가입 중 오류가 발생했습니다" }, 500);
  }
});

// 로그인
auth.post("/login", async (c) => {
  try {
    const { email, password } = await c.req.json();

    if (!email || !password) {
      return c.json({ error: "이메일과 비밀번호를 입력해주세요" }, 400);
    }

    const userData = (await c.env.PICKS_KV.get(`user:${email}`, "json")) as UserData | null;

    if (!userData) {
      return c.json({ error: "가입되지 않은 이메일입니다" }, 401);
    }

    const hashedPassword = await hashPassword(password);
    if (userData.password !== hashedPassword) {
      return c.json({ error: "비밀번호가 올바르지 않습니다" }, 401);
    }

    const token = await createUserSession(c.env.PICKS_KV, email);

    return c.json({
      success: true,
      token,
      user: { email, name: userData.name },
    });
  } catch (error) {
    console.error("Login Error:", error);
    return c.json({ error: "로그인 중 오류가 발생했습니다" }, 500);
  }
});

// 로그아웃
auth.post("/logout", async (c) => {
  try {
    const authHeader = c.req.header("Authorization");
    const token = authHeader?.replace("Bearer ", "");

    if (token) {
      await c.env.PICKS_KV.delete(`session:${token}`);
    }

    return c.json({ success: true });
  } catch (error) {
    console.error("Logout Error:", error);
    return c.json({ error: "로그아웃 중 오류가 발생했습니다" }, 500);
  }
});

// 현재 사용자 정보
auth.get("/me", async (c) => {
  try {
    const authHeader = c.req.header("Authorization");
    const token = authHeader?.replace("Bearer ", "");

    if (!token) {
      return c.json({ error: "인증이 필요합니다" }, 401);
    }

    const email = await verifyUserSession(c.env.PICKS_KV, token);
    if (!email) {
      return c.json({ error: "세션이 만료되었습니다" }, 401);
    }

    const userData = (await c.env.PICKS_KV.get(`user:${email}`, "json")) as UserData | null;

    if (!userData) {
      return c.json({ error: "사용자를 찾을 수 없습니다" }, 404);
    }

    return c.json({
      user: { email: userData.email, name: userData.name },
    });
  } catch (error) {
    console.error("Auth Me Error:", error);
    return c.json({ error: "사용자 정보 조회 중 오류가 발생했습니다" }, 500);
  }
});

export default auth;
