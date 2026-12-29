import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button, TextField, Alert } from "@mui/material";
import { Link, useNavigate } from "react-router-dom";
import { api, notify } from "../api/client";
import { useAuth } from "../context/session";
export function LoginPage({ signup = false }: { signup?: boolean }) {
  const { login } = useAuth(),
    nav = useNavigate();
  const [error, set] = useState(""),
    [activate, show] = useState(false);
  const schema = z
    .object({
      email: z.email("Enter a valid email"),
      password: z
        .string()
        .min(
          signup ? 8 : 1,
          signup ? "Use at least eight characters" : "Enter your password",
        ),
      confirm: z.string().optional(),
    })
    .refine((v) => !signup || v.confirm === v.password, {
      path: ["confirm"],
      message: "Passwords must match",
    });
  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(schema) });
  return (
    <main className="auth">
      <section>
        <b>◈　River Bank</b>
        <h1>{signup ? "Create your login" : "Welcome back"}</h1>
        <p>Your email address is your banking username.</p>
        <form
          noValidate
          onSubmit={handleSubmit(async ({ email, password }) => {
            set("");
            try {
              if (signup) {
                await api.post("/auth/register", { email, password });
                notify("Registered. Activate your email before signing in.");
                nav("/login");
              } else {
                await login(email, password);
                nav("/dashboard");
              }
            } catch {
              set(
                signup
                  ? "Registration failed. Please check your details."
                  : "Sign-in failed. Check your credentials and email activation.",
              );
            }
          })}
        >
          <TextField
            label="Email address"
            {...register("email")}
            helperText={errors.email?.message}
          />
          <TextField
            label="Password"
            type="password"
            {...register("password")}
            helperText={errors.password?.message}
          />
          {signup && (
            <TextField
              label="Confirm password"
              type="password"
              {...register("confirm")}
              helperText={errors.confirm?.message}
            />
          )}
          {error && <Alert severity="error">{error}</Alert>}
          <Button type="submit" variant="contained" disabled={isSubmitting}>
            {signup ? "Register" : "Sign in"}
          </Button>
        </form>
        <Link to={signup ? "/login" : "/register"}>
          {signup ? "Return to sign in" : "Create a login"}
        </Link>
        {!signup && (
          <>
            <Button
              onClick={async () => {
                try {
                  await api.post("/auth/activation/request", {
                    email: getValues("email"),
                  });
                  show(true);
                } catch {}
              }}
            >
              Request activation code
            </Button>
            {activate && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const code = new FormData(e.currentTarget).get("code");
                  try {
                    await api.post("/auth/activation/verify", {
                      email: getValues("email"),
                      code,
                    });
                    show(false);
                    notify("Activated. Sign in now.");
                  } catch {}
                }}
              >
                <TextField name="code" label="Activation code" required />
                <Button type="submit">Activate</Button>
              </form>
            )}
          </>
        )}
      </section>
    </main>
  );
}
export const RegisterPage = () => <LoginPage signup />;
