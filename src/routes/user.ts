// ========== 사용자 즐겨찾기 API ==========

import { Hono } from "hono";
import type { Env, FavoriteItem } from "../types";
import { verifyUserSession } from "../helpers";

const user = new Hono<{ Bindings: Env }>();

// 즐겨찾기 목록 조회
user.get("/favorites", async (c) => {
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

    const favorites =
      ((await c.env.PICKS_KV.get(`favorites:${email}`, "json")) as FavoriteItem[]) || [];

    return c.json({ favorites });
  } catch (error) {
    console.error("Get Favorites Error:", error);
    return c.json({ error: "즐겨찾기 조회 중 오류가 발생했습니다" }, 500);
  }
});

// 즐겨찾기 추가
user.post("/favorites", async (c) => {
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

    const { code, name } = await c.req.json();

    if (!code || !name) {
      return c.json({ error: "종목 코드와 이름이 필요합니다" }, 400);
    }

    let favorites =
      ((await c.env.PICKS_KV.get(`favorites:${email}`, "json")) as FavoriteItem[]) || [];

    if (favorites.some((f) => f.code === code)) {
      return c.json({ error: "이미 즐겨찾기에 추가된 종목입니다" }, 400);
    }

    favorites.push({
      code,
      name,
      addedAt: new Date().toISOString(),
    });

    await c.env.PICKS_KV.put(`favorites:${email}`, JSON.stringify(favorites));

    return c.json({ success: true, favorites });
  } catch (error) {
    console.error("Add Favorite Error:", error);
    return c.json({ error: "즐겨찾기 추가 중 오류가 발생했습니다" }, 500);
  }
});

// 즐겨찾기 삭제
user.delete("/favorites/:code", async (c) => {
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

    const code = c.req.param("code");

    let favorites =
      ((await c.env.PICKS_KV.get(`favorites:${email}`, "json")) as FavoriteItem[]) || [];

    favorites = favorites.filter((f) => f.code !== code);

    await c.env.PICKS_KV.put(`favorites:${email}`, JSON.stringify(favorites));

    return c.json({ success: true, favorites });
  } catch (error) {
    console.error("Remove Favorite Error:", error);
    return c.json({ error: "즐겨찾기 삭제 중 오류가 발생했습니다" }, 500);
  }
});

export default user;
