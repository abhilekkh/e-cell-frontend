"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  adminLoginPath,
  adminPath,
  getAuthorizedOrganizerSession,
  getOrganizerSession,
} from "./access";

const decision = z.object({
  teamId: z.string().uuid(),
  status: z.enum(["qualified", "not_qualified"]),
});

const problemStatementSchema = z.object({
  originalCode: z.string().trim().optional().or(z.literal("")),
  code: z.string().trim().max(60).optional().or(z.literal("")),
  number: z.string().trim().max(10).optional().or(z.literal("")),
  track: z.string().trim().max(80).optional().or(z.literal("")),
  companyName: z.string().trim().max(80).optional().or(z.literal("")),
  metric: z.string().trim().max(80).optional().or(z.literal("")),
  title: z.string().trim().min(1, "Enter a problem statement title.").max(160),
  brief: z.string().trim().max(2000).optional().or(z.literal("")),
  deliverable: z.string().trim().max(1000).optional().or(z.literal("")),
  sortOrder: z.coerce.number().int().min(0).max(999).optional(),
  attachmentPath: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]+\/[a-z0-9._-]+\.pdf$/)
    .optional()
    .or(z.literal("")),
  isPublished: z.boolean(),
});

const updateSchema = z.object({
  title: z.string().trim().min(1).max(140),
  category: z.enum([
    "announcement",
    "problem_statements",
    "deadline",
    "results",
  ]),
  message: z.string().trim().min(1).max(4000),
});

export async function saveDecision(form: FormData) {
  const supabase = await getOrganizerSession();
  const parsed = decision.safeParse({
    teamId: form.get("teamId"),
    status: form.get("status"),
  });
  if (!parsed.success) redirect(`${adminPath}?notice=invalid`);

  const { teamId, status } = parsed.data;
  const { error } = await supabase.rpc("business_mandate_save_decision", {
    p_team_id: teamId,
    p_status: status,
  });
  if (error) {
    redirect(
      `${adminPath}?notice=${error.code === "P0001" ? "locked" : "save-error"}`,
    );
  }

  revalidatePath(adminPath);
  redirect(`${adminPath}?notice=saved`);
}

export async function publishResults(form: FormData) {
  const supabase = await getOrganizerSession();
  if (form.get("confirm") !== "yes") redirect(`${adminPath}?notice=confirm`);

  const { data: count, error } = await supabase.rpc(
    "business_mandate_publish_results",
  );
  if (error) {
    redirect(
      `${adminPath}?notice=${error.code === "P0001" ? "incomplete" : "publish-error"}`,
    );
  }

  revalidatePath(adminPath);
  revalidatePath("/business-mandate/dashboard");
  redirect(`${adminPath}?notice=${count ? "published" : "no-drafts"}`);
}

export async function downloadDeck(form: FormData) {
  const supabase = await getAuthorizedOrganizerSession();
  const teamId = z.string().uuid().safeParse(form.get("teamId"));
  if (!teamId.success) redirect(`${adminPath}?notice=download-error`);

  const { data, error } = await supabase.storage
    .from("business-mandate-decks")
    .createSignedUrl(`${teamId.data}/pitch-deck.pdf`, 60, {
      download: "pitch-deck.pdf",
    });

  if (error || !data) redirect(`${adminPath}?notice=download-error`);
  redirect(data.signedUrl);
}

export async function downloadVideo(form: FormData) {
  const supabase = await getAuthorizedOrganizerSession();
  const teamId = z.string().uuid().safeParse(form.get("teamId"));
  if (!teamId.success) redirect(`${adminPath}?notice=video-download-error`);

  const [{ data: submission }, { data: objects }] = await Promise.all([
    supabase
      .from("business_mandate_submissions")
      .select("video_path")
      .eq("team_id", teamId.data)
      .maybeSingle(),
    supabase.storage
      .from("business-mandate-videos")
      .list(teamId.data, { limit: 5 }),
  ]);

  const fallbackName = objects?.find((item) =>
    /^pitch-video\.(mp4|webm|mov)$/i.test(item.name),
  )?.name;
  const videoPath =
    submission?.video_path ??
    (fallbackName ? `${teamId.data}/${fallbackName}` : null);

  if (!videoPath) redirect(`${adminPath}?notice=video-download-error`);

  const fileName = videoPath.split("/").pop() ?? "pitch-video.mp4";
  const { data, error } = await supabase.storage
    .from("business-mandate-videos")
    .createSignedUrl(videoPath, 60, { download: fileName });

  if (error || !data) redirect(`${adminPath}?notice=video-download-error`);
  redirect(data.signedUrl);
}

export async function saveProblemStatement(form: FormData): Promise<{
  error: string | null;
  savedCode?: string;
}> {
  const supabase = await getAuthorizedOrganizerSession();
  const parsed = problemStatementSchema.safeParse({
    originalCode: form.get("originalCode") ?? "",
    code: form.get("code") ?? "",
    number: form.get("number") ?? "",
    track: form.get("track") ?? "",
    companyName: form.get("companyName") ?? "",
    metric: form.get("metric") ?? "",
    title: form.get("title"),
    brief: form.get("brief") ?? "",
    deliverable: form.get("deliverable") ?? "",
    sortOrder: form.get("sortOrder") || undefined,
    attachmentPath: form.get("attachmentPath") ?? "",
    isPublished: form.get("isPublished") === "yes",
  });

  if (!parsed.success) {
    return {
      error:
        parsed.error.issues[0]?.message ??
        "Check the problem statement fields and try again.",
    };
  }

  const {
    originalCode,
    code: rawCode,
    number: rawNumber,
    track,
    companyName,
    metric,
    title,
    brief,
    deliverable,
    sortOrder: rawSortOrder,
    attachmentPath,
    isPublished,
  } = parsed.data;

  const slugFromTitle = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32);

  const normalizedCode =
    (rawCode ?? "")
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) ||
    slugFromTitle ||
    `ps-${Date.now().toString(36)}`;

  let resolvedOrder = rawSortOrder;
  if (resolvedOrder === undefined) {
    const { count } = await supabase
      .from("business_mandate_problem_statements")
      .select("code", { count: "exact", head: true });
    resolvedOrder = (count ?? 0) + 1;
  }

  const resolvedNumber =
    (rawNumber ?? "").trim() || String(resolvedOrder).padStart(2, "0");

  const now = new Date().toISOString();
  const payload = {
    code: normalizedCode,
    number: resolvedNumber,
    track: track ?? "",
    company_name: companyName || null,
    metric: metric ?? "",
    title,
    brief: brief ?? "",
    deliverable: deliverable ?? "",
    sort_order: resolvedOrder,
    attachment_path: attachmentPath || null,
    is_active: true,
    is_published: isPublished,
    published_at: isPublished ? now : null,
    updated_at: now,
  };

  if (originalCode && originalCode === normalizedCode) {
    const { error } = await supabase
      .from("business_mandate_problem_statements")
      .update(payload)
      .eq("code", originalCode);
    if (error) {
      return {
        error: "Could not update the problem statement. Please try again.",
      };
    }
  } else {
    if (originalCode && originalCode !== normalizedCode) {
      await supabase
        .from("business_mandate_problem_statements")
        .delete()
        .eq("code", originalCode);
    }
    const { error } = await supabase
      .from("business_mandate_problem_statements")
      .upsert(payload, { onConflict: "code" });
    if (error) {
      return {
        error: "Could not save the problem statement. Please try again.",
      };
    }
  }

  revalidatePath(adminPath);
  revalidatePath("/business-mandate");
  revalidatePath("/business-mandate/dashboard");
  return { error: null, savedCode: normalizedCode };
}

export async function toggleProblemStatementPublish(form: FormData) {
  const supabase = await getAuthorizedOrganizerSession();
  const mode = String(form.get("mode") ?? "");
  const code = String(form.get("code") ?? "").trim();
  const now = new Date().toISOString();

  if (mode === "publish_all") {
    const { error } = await supabase
      .from("business_mandate_problem_statements")
      .update({
        is_published: true,
        published_at: now,
        updated_at: now,
      })
      .eq("is_active", true);
    if (error) redirect(`${adminPath}?tab=statements&notice=ps-publish-error`);

    revalidatePath(adminPath);
    revalidatePath("/business-mandate");
    revalidatePath("/business-mandate/dashboard");
    redirect(`${adminPath}?tab=statements&notice=ps-posted-all`);
  }

  if (mode === "unpublish_all") {
    const { error } = await supabase
      .from("business_mandate_problem_statements")
      .update({
        is_published: false,
        published_at: null,
        updated_at: now,
      })
      .eq("is_active", true);
    if (error) redirect(`${adminPath}?tab=statements&notice=ps-publish-error`);

    revalidatePath(adminPath);
    revalidatePath("/business-mandate");
    revalidatePath("/business-mandate/dashboard");
    redirect(`${adminPath}?tab=statements&notice=ps-unposted-all`);
  }

  if ((mode === "publish_one" || mode === "unpublish_one") && code) {
    const publish = mode === "publish_one";
    const { error } = await supabase
      .from("business_mandate_problem_statements")
      .update({
        is_published: publish,
        published_at: publish ? now : null,
        updated_at: now,
      })
      .eq("code", code);
    if (error) redirect(`${adminPath}?tab=statements&notice=ps-publish-error`);

    revalidatePath(adminPath);
    revalidatePath("/business-mandate");
    revalidatePath("/business-mandate/dashboard");
    redirect(
      `${adminPath}?tab=statements&notice=${publish ? "ps-posted-one" : "ps-unposted-one"}`,
    );
  }

  redirect(`${adminPath}?tab=statements&notice=ps-invalid`);
}

export async function deleteProblemStatement(form: FormData) {
  const supabase = await getAuthorizedOrganizerSession();
  const code = z
    .string()
    .trim()
    .regex(/^[a-z0-9-]+$/)
    .safeParse(form.get("code"));
  if (!code.success) redirect(`${adminPath}?tab=statements&notice=ps-invalid`);

  const attachmentPath = String(form.get("attachmentPath") ?? "").trim();
  if (attachmentPath) {
    await supabase.storage
      .from("business-mandate-ps-files")
      .remove([attachmentPath]);
  }

  const { error } = await supabase
    .from("business_mandate_problem_statements")
    .delete()
    .eq("code", code.data);

  if (error) redirect(`${adminPath}?tab=statements&notice=ps-delete-error`);

  revalidatePath(adminPath);
  revalidatePath("/business-mandate");
  revalidatePath("/business-mandate/dashboard");
  redirect(`${adminPath}?tab=statements&notice=ps-deleted`);
}

export async function sendTeamUpdate(form: FormData) {
  const supabase = await getAuthorizedOrganizerSession();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const parsed = updateSchema.safeParse({
    title: form.get("title"),
    category: form.get("category"),
    message: form.get("message"),
  });

  if (!parsed.success) {
    redirect(`${adminPath}?tab=updates&notice=update-invalid`);
  }

  const { error } = await supabase.from("business_mandate_updates").insert({
    title: parsed.data.title,
    category: parsed.data.category,
    message: parsed.data.message,
    created_by: user?.id ?? null,
  });

  if (error) {
    redirect(`${adminPath}?tab=updates&notice=update-error`);
  }

  let emailSent = false;
  const resendKey = process.env.RESEND_API_KEY;
  const resendFrom = process.env.RESEND_FROM_EMAIL;

  if (resendKey && resendFrom) {
    try {
      const { data: teams } = await supabase.rpc(
        "business_mandate_review_teams",
      );
      const recipients = new Set<string>();
      if (Array.isArray(teams)) {
        for (const team of teams as Array<{ members?: unknown }>) {
          if (Array.isArray(team.members)) {
            for (const member of team.members as Array<{ email?: unknown }>) {
              if (typeof member?.email === "string" && member.email.trim()) {
                recipients.add(member.email.trim().toLowerCase());
              }
            }
          }
        }
      }

      if (recipients.size > 0) {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: resendFrom,
            to: [resendFrom],
            bcc: Array.from(recipients),
            subject: `[Business Mandate] ${parsed.data.title}`,
            text: `${parsed.data.message}\n\nCheck your Team Dashboard: ${process.env.NEXT_PUBLIC_SITE_URL ?? ""}/business-mandate/dashboard`,
          }),
        });
        emailSent = res.ok;
      }
    } catch {
      emailSent = false;
    }
  }

  revalidatePath(adminPath);
  revalidatePath("/business-mandate/dashboard");
  redirect(
    `${adminPath}?tab=updates&notice=${emailSent ? "update-sent-email" : "update-sent"}`,
  );
}

export async function deleteTeamUpdate(form: FormData) {
  const supabase = await getAuthorizedOrganizerSession();
  const id = z.string().uuid().safeParse(form.get("id"));
  if (!id.success) redirect(`${adminPath}?tab=updates&notice=update-invalid`);

  const { error } = await supabase
    .from("business_mandate_updates")
    .delete()
    .eq("id", id.data);

  if (error) redirect(`${adminPath}?tab=updates&notice=update-delete-error`);

  revalidatePath(adminPath);
  revalidatePath("/business-mandate/dashboard");
  redirect(`${adminPath}?tab=updates&notice=update-deleted`);
}

export async function signOutOrganizer() {
  const supabase = await getOrganizerSession();
  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error) redirect(`${adminPath}?notice=signout-error`);
  redirect(adminLoginPath);
}
