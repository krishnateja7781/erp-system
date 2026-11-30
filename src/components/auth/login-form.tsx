
"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import * as z from "zod";
import Link from '@/components/app-link';

import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { Loader2, LogIn, GraduationCap, Eye, EyeOff } from "lucide-react";
import { safeNextPath } from "@/lib/safe-redirect";

const formSchema = z.object({
  email: z.string().email({ message: "Please enter a valid email address" }).trim().toLowerCase(),
  password: z.string().min(1, { message: "Password is required" }),
});

export function LoginForm() {
  const { toast } = useToast();
  const [isLoading, setIsLoading] = React.useState(false);
  const [showPassword, setShowPassword] = React.useState(false);

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: { email: "", password: "" },
  });

  // Explain why the user landed here (expired reset link).
  React.useEffect(() => {
    const err = new URLSearchParams(window.location.search).get('error');
    if (err === 'link_expired') {
      toast({ variant: 'destructive', title: 'Link expired', description: 'That email link is invalid or has expired. Please request a new one.' });
    }
  }, [toast]);

  async function onSubmit(values: z.infer<typeof formSchema>) {
    setIsLoading(true);

    try {
      // Call our dedicated login API route — avoids cookie timing issues with server actions
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: values.email.trim().toLowerCase(),
          password: values.password,
        }),
        credentials: 'include', // ensure cookies are sent/received
      });

      const result = await res.json();

      if (!res.ok || result.error) {
        toast({
          variant: "destructive",
          title: "Login Failed",
          description: result.error || "Invalid email or password.",
        });
        setIsLoading(false);
        return;
      }

      toast({
        title: "Login Successful",
        description: "Welcome back! Navigating to your portal...",
      });

      // Hard navigate — ensures the browser picks up newly-set session cookies
      // on a fresh full HTTP request. Middleware will detect the role and route correctly.
      // Return to the page the user originally asked for (same-site paths only);
      // middleware still enforces that the role may open it.
      const nextParam = new URLSearchParams(window.location.search).get('next');
      const next = safeNextPath(nextParam, window.location.origin);
      if (nextParam && next !== '/') {
        window.location.href = next;
        return;
      }
      const role = result.role;
      if (role === 'super_admin') {
        window.location.href = '/admin/dashboard';
      } else if (role === 'teacher') {
        window.location.href = '/teacher/dashboard';
      } else if (role === 'student') {
        window.location.href = '/student/dashboard';
      } else if (role === 'employee') {
        window.location.href = '/employee/dashboard';
      } else {
        window.location.href = '/';
      }

    } catch (err: any) {
      console.error("Login error:", err);
      toast({
        variant: "destructive",
        title: "Login Error",
        description: "An unexpected error occurred. Please try again.",
      });
      setIsLoading(false);
    }
  }

  return (
    <Card className="w-full max-w-md shadow-elevated border-0 bg-card/90 backdrop-blur-xl">
      <CardHeader className="text-center pb-2 pt-8">
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-blue-600 text-primary-foreground shadow-lg shadow-primary/25">
          <GraduationCap size={32} />
        </div>
        <CardTitle className="text-2xl font-bold tracking-tight">SSN Student Hub</CardTitle>
        <CardDescription className="text-muted-foreground mt-1">Sign in to access your portal</CardDescription>
      </CardHeader>
      <CardContent className="px-7 pb-4">
        <Form {...form}>
          {/* autoComplete="off" prevents Chrome from showing password breach popups */}
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5" autoComplete="off">
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Email Address</FormLabel>
                  <FormControl>
                    <Input type="email" placeholder="Enter your email address" autoComplete="off" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="password"
              render={({ field }) => (
                <FormItem>
                  <div className="flex items-center justify-between">
                    <FormLabel>Password</FormLabel>
                    <Link href="/forgot-password" className="inline-block py-2 text-xs text-primary hover:underline">Forgot password?</Link>
                  </div>
                  <FormControl>
                    <div className="relative">
                      <Input
                        type={showPassword ? "text" : "password"}
                        placeholder="Enter your password"
                        autoComplete="new-password"
                        className="pr-10"
                        {...field}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        aria-pressed={showPassword}
                        title={showPassword ? "Hide password" : "Show password"}
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit" className="w-full" disabled={isLoading}>
              {isLoading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Signing in...
                </>
              ) : (
                <>
                  <LogIn className="mr-2 h-4 w-4" />
                  Sign In
                </>
              )}
            </Button>
          </form>
        </Form>
      </CardContent>
      <CardFooter className="flex flex-col gap-2 text-sm text-center">
        <p className="text-muted-foreground">
          New Student?&nbsp;
          <Link href="/signup" className="inline-block py-2 text-primary hover:underline font-medium">
            Create an account
          </Link>
        </p>
        <p className="text-muted-foreground">OR</p>
        <Link href="/admin-signup" className="inline-block py-2 text-primary hover:underline font-medium">
          Register as Admin
        </Link>
        <Link href="/privacy" className="inline-block py-2 mt-2 text-xs text-muted-foreground hover:underline">
          Privacy notice
        </Link>
      </CardFooter>
    </Card>
  );
}
