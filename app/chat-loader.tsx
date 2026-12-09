"use client";
import dynamic from "next/dynamic";
export default dynamic(() => import("./chat"), {ssr:false, loading:() => <p role="status">Loading chats…</p>});
