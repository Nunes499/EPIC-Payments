"use client";

import { useAuth } from "@/components/auth/AuthProvider";
import AppLayout from "@/components/layout/AppLayout";
import SmsForm from "./SmsForm";
import s from "./preview.module.css";

export default function PayByLink() {
  const { user, loading } = useAuth();
  if (loading) return <p>A verificar o acesso…</p>;
  if (!user?.is_active) return <p>Área indisponível.</p>;
  return <AppLayout hideHeader><div className={s.wrap}>
    <SmsForm key={user.id}/>
  </div></AppLayout>;
}
