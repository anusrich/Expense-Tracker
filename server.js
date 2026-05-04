require("dotenv").config();
const path = require("path");
const express = require("express");

const app = express();
const PORT = 3000;

const GROQ_API_KEY = process.env.GROQ_API_KEY;

app.use(express.json());

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

app.use(express.static("."));

app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.header("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  return next();
});

function buildBudgetAdvicePrompt(body) {
  const transactions = Array.isArray(body?.transactions) ? body.transactions : [];
  const bs = body?.budgetSettings && typeof body.budgetSettings === "object" ? body.budgetSettings : {};
  const bd = body?.budgetBreakdown && typeof body.budgetBreakdown === "object" ? body.budgetBreakdown : {};

  const txLines =
    transactions.length === 0
      ? "No transactions recorded."
      : transactions
          .map((e, i) => {
            const name = e?.name ?? "Unknown";
            const category = e?.category ?? "Other";
            const amount = Number(e?.amount ?? 0).toFixed(2);
            const type = e?.type ?? "expense";
            const date = e?.date && String(e.date).trim() ? ` | Date: ${String(e.date).trim()}` : "";
            const expPay =
              e?.expectedPaymentDate && String(e.expectedPaymentDate).trim()
                ? ` | Expected payment: ${String(e.expectedPaymentDate).trim()}`
                : "";
            const notes = e?.notes && String(e.notes).trim() ? ` | Notes: ${String(e.notes).trim()}` : "";
            return `${i + 1}. ${name} | $${amount} | ${category} | Type: ${type}${date}${expPay}${notes}`;
          })
          .join("\n");

  const totalBudget = Number(bs.totalBudget ?? 0);
  const pre = Number(bd.preEncumbered ?? bd.pre ?? 0);
  const enc = Number(bd.encumbered ?? bd.enc ?? 0);
  const spent = Number(bd.actuallySpent ?? bd.spent ?? 0);
  const income = Number(bd.income ?? 0);
  const remaining = Number(bd.remainingAvailable ?? bd.remaining ?? 0);

  return [
    "You are an expert budget, grants, and organizational finance analyst.",
    "",
    "=== BUDGET SETTINGS ===",
    `Department / project: ${String(bs.department || "").trim() || "Not set"}`,
    `Total budget (USD): $${totalBudget.toFixed(2)}`,
    `Budget period start: ${String(bs.periodStart || "").trim() || "Not set"}`,
    `Budget expiry / period end: ${String(bs.periodEnd || "").trim() || "Not set"}`,
    "",
    "=== CURRENT BUDGET BREAKDOWN (USD) ===",
    `Pre-encumbered (planned): $${pre.toFixed(2)}`,
    `Encumbered (committed): $${enc.toFixed(2)}`,
    `Actually spent: $${spent.toFixed(2)}`,
    `Income / credits: $${income.toFixed(2)}`,
    `Remaining available (budget − pre − enc − spent + income): $${remaining.toFixed(2)}`,
    "",
    "=== COMPLETE TRANSACTION HISTORY ===",
    txLines,
    "",
    "Today's context: use the period end date as the budget expiry when reasoning about timing and runway.",
    "",
    "Respond with clear numbered sections covering ALL of the following:",
    "1. Whether spending and encumbrances are on track relative to the total budget and period dates.",
    "2. Which encumbrances appear overdue for conversion to actual expenses (use expected payment dates vs today when present; if missing, say what data would be needed).",
    "3. Recommended average DAILY spending rate to use the remaining budget safely before expiry (show a brief calculation using remaining ÷ days left when dates allow).",
    "4. Pre-encumbrances that should be released or committed next, with brief rationale.",
    "5. Risk assessment: could the period end with significant unspent funds, a shortfall, or cash-flow strain?",
    "6. Suggested optimal expense and encumbrance timing relative to the expiry date.",
    "",
    "Be specific, practical, and concise. Use bullet points within sections where helpful."
  ].join("\n");
}

app.post("/api/advice", async (req, res) => {
  const prompt = buildBudgetAdvicePrompt(req.body ?? {});

  try {
    if (!GROQ_API_KEY?.trim() || GROQ_API_KEY.trim() === "paste_your_actual_key_here") {
      console.error("[/api/advice] Missing GROQ_API_KEY.");
      return res.status(500).json({ error: "Server API key is not configured." });
    }

    const groqResponse = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${GROQ_API_KEY}`
      },
      body: JSON.stringify({
        model: "llama-3.1-8b-instant",
        messages: [{ role: "user", content: prompt }],
        temperature: 0.65
      })
    });

    if (!groqResponse.ok) {
      const errorText = await groqResponse.text();
      console.error("[/api/advice] Groq API error", {
        status: groqResponse.status,
        statusText: groqResponse.statusText,
        body: errorText
      });
      return res.status(groqResponse.status).json({ error: errorText || "Groq API request failed." });
    }

    const data = await groqResponse.json();
    const advice = data?.choices?.[0]?.message?.content?.trim();

    if (!advice) {
      console.error("[/api/advice] Groq API returned no advice");
      return res.status(502).json({ error: "No advice returned from Groq API." });
    }

    return res.json({ advice });
  } catch (error) {
    console.error("[/api/advice] Request failed", {
      message: error?.message,
      stack: error?.stack
    });
    return res.status(500).json({ error: "Failed to fetch AI advice." });
  }
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
