import { useState, useEffect, useRef } from "react";

const SK_PROFILE = "opp_profile";
const SK_SAVED   = "opp_saved";
const SK_ESSAYS  = "opp_essays";

const DEFAULT_PROFILE = {
  name:"", email:"", nationality:"", currentCountry:"",
  university:"", major:"Computer Science", gpa:"", gpaScale:"4.0",
  degree:"Bachelor's", gradYear:"", visaStatus:"F-1 Student Visa",
  researchInterests:"AI/ML, Software Engineering", researchExperience:"",
  workExperience:"", skills:"Python, C++, Machine Learning", awards:"",
  languages:"English", personalStatement:"", targetDegree:"PhD",
  targetField:"Computer Science / AI",
};

const STATUSES = ["Saved","Applied","Interview","Accepted","Rejected"];
const STATUS_CLR = {
  Saved:    {bg:"#1a1a1a",text:"#6b7280",border:"#2d2d2d"},
  Applied:  {bg:"#1a1f2e",text:"#818cf8",border:"#2d3a5a"},
  Interview:{bg:"#1f1a00",text:"#fbbf24",border:"#3d3500"},
  Accepted: {bg:"#1a2a1a",text:"#4ade80",border:"#2d5a2d"},
  Rejected: {bg:"#2a1a1a",text:"#f87171",border:"#5a2d2d"},
};
const TYPE_CLR = {
  scholarship:{bg:"#1a2a1a",border:"#2d5a2d",text:"#5cdd5c",dot:"#4ade80"},
  fellowship: {bg:"#1a1a2e",border:"#2d2d5a",text:"#818cf8",dot:"#6366f1"},
  internship: {bg:"#2a1a1a",border:"#5a2d2d",text:"#f87171",dot:"#ef4444"},
};
const ESSAY_TYPES = ["Personal Statement","Statement of Purpose","Research Statement","Cover Letter","Scholarship Essay","Diversity Statement","Other"];
const PRESETS = [
  {label:"All Opportunities",   icon:"🌐", query:"Find opportunities"},
  {label:"Scholarships",        icon:"🎓", query:"Find scholarships"},
  {label:"Fellowships",         icon:"⭐", query:"Find fellowships"},
  {label:"Internships",         icon:"💼", query:"Find internships"},
  {label:"PhD Funding",         icon:"🔬", query:"Find PhD funding"},
  {label:"Summer 2025",         icon:"☀️", query:"Find summer 2025 opportunities"},
];

const FILTER_OPTIONS = {
  type:   ["Any Type","scholarship","fellowship","internship"],
  level:  ["Any Level","undergraduate","masters","phd","postdoc"],
  timing: ["Any Timing","open now","closing soon","summer 2025","fall 2025","rolling"],
  intl:   ["All","international ok","us citizens only"],
  phd:    ["Any","phd relevant","not phd"],
};

// ── API call helper (Anthropic) ───────────────────────────────────────────────
const API_KEY = "YOUR-API-KEY-HERE"; // paste your key from console.anthropic.com

async function callClaude({ system, messages, max_tokens = 4000 }) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": API_KEY,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-5",
      max_tokens,
      system,
      messages,
    }),
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { throw new Error("Non-JSON response: " + text.slice(0,120)); }
  if (!res.ok) throw new Error("API " + res.status + ": " + (data?.error?.message || text.slice(0,120)));
  return data;
}

// ── Extract JSON array from messy text ────────────────────────────────────────
function extractJSON(raw) {
  const clean = raw.replace(/```json|```/g,"").trim();
  const start = clean.indexOf("[");
  const end   = clean.lastIndexOf("]");
  if (start === -1 || end === -1) return null;
  try { return JSON.parse(clean.slice(start, end+1)); } catch { return null; }
}

// ── System prompt ─────────────────────────────────────────────────────────────
function makePrompt(profile, essays) {
  const p = profile;
  const essayCtx = essays?.length
    ? "\n\nSTUDENT WRITING SAMPLES – mirror their voice when drafting:\n" +
      essays.map((e,i) => `[${e.label}]:\n${e.content.slice(0,600)}`).join("\n\n---\n\n")
    : "";
  return (
    `You are an expert advisor for international CS PhD applicants seeking scholarships, fellowships, and internships.

STUDENT PROFILE:
- Name: ${p.name||"International CS student"}
- Nationality: ${p.nationality||"International"}
- University: ${p.university||"Not specified"}
- Degree: ${p.degree} in ${p.major}, graduating ${p.gradYear||"soon"}
- GPA: ${p.gpa||"N/A"}/${p.gpaScale}
- Visa: ${p.visaStatus}
- Research interests: ${p.researchInterests}
- Skills: ${p.skills}
- Research experience: ${p.researchExperience||"Not specified"}
- Work experience: ${p.workExperience||"Not specified"}
- Awards: ${p.awards||"None listed"}
- Target: ${p.targetDegree} in ${p.targetField}
${essayCtx}

SEARCH INSTRUCTIONS – when asked to find opportunities:
- Find REAL, CURRENT opportunities from 2024-2025. Prioritize ones open or opening soon.
- Return ONLY a raw JSON array. No text before or after. No markdown fences.
- Array starts with [ and ends with ]
- Each object must have ALL these fields:
  { id, name, type (scholarship|fellowship|internship), organization, amount,
    open_date (when apps open e.g. "August 2025" or "Open now"),
    close_date (deadline e.g. "October 15, 2025"),
    status (open|opening soon|closed|rolling),
    international (bool), phd_relevant (bool), summer (bool),
    level (undergraduate|masters|phd|postdoc|any),
    description, requirements, url, tags[], match_reason }
- Use "See website" only if truly unknown
- Include ALL types by default unless user specifies one
- Do NOT assume PhD only — include all levels unless asked

DRAFT INSTRUCTIONS – when asked to write application docs:
- Write complete, personalized documents using the student's real details
- Match their writing voice from samples if provided`
  );
}

// ── Components ────────────────────────────────────────────────────────────────

function OppCard({ opp, onDraft, onSave, savedIds }) {
  const [open, setOpen] = useState(false);
  const c = TYPE_CLR[opp.type] || TYPE_CLR.scholarship;
  const saved = savedIds.includes(opp.id);
  return (
    <div onClick={() => setOpen(o => !o)}
      style={{background:c.bg,border:`1px solid ${c.border}`,borderRadius:12,padding:16,cursor:"pointer",position:"relative",overflow:"hidden"}}>
      <div style={{position:"absolute",top:0,left:0,right:0,height:2,background:`linear-gradient(90deg,${c.dot},transparent)`}}/>

      {/* Tags row */}
      <div style={{display:"flex",gap:5,flexWrap:"wrap",marginBottom:8}}>
        <Tag bg={c.border} color={c.text}>{opp.type}</Tag>
        {opp.international && <Tag bg="#1a1f1a" color="#86efac">✓ Intl OK</Tag>}
        {opp.summer        && <Tag bg="#1f1a00" color="#fbbf24">Summer</Tag>}
        {opp.level && opp.level !== "any" && <Tag bg="#1a1f2e" color="#67e8f9">{opp.level}</Tag>}
        {opp.status && <span style={{fontSize:9,fontFamily:"'DM Mono',monospace",padding:"2px 7px",borderRadius:20,
          background:opp.status==="open"?"#1a2a1a":opp.status==="rolling"?"#1a1f2e":opp.status==="opening soon"?"#1f1a00":"#2a1a1a",
          color:opp.status==="open"?"#4ade80":opp.status==="rolling"?"#818cf8":opp.status==="opening soon"?"#fbbf24":"#f87171"}}>
          {opp.status}
        </span>}
      </div>

      {/* Name + org */}
      <p style={{margin:"0 0 2px",fontSize:14,fontFamily:"'Fraunces',serif",color:"#f0ede8",fontWeight:600,lineHeight:1.3}}>{opp.name}</p>
      <p style={{margin:"0 0 8px",fontSize:11,color:"#6b7280",fontFamily:"'DM Mono',monospace"}}>{opp.organization}</p>

      {/* Amount + dates row */}
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-end",flexWrap:"wrap",gap:6}}>
        <div>
          {opp.amount && <p style={{margin:0,fontSize:12,fontFamily:"'DM Mono',monospace",color:c.text,fontWeight:700}}>{opp.amount}</p>}
        </div>
        <div style={{textAlign:"right"}}>
          <p style={{margin:0,fontSize:10,color:"#6b7280",fontFamily:"'DM Mono',monospace"}}>Opens: {opp.open_date||"See website"}</p>
          <p style={{margin:"2px 0 0",fontSize:10,color:"#f87171",fontFamily:"'DM Mono',monospace"}}>Closes: {opp.close_date||opp.deadline||"See website"}</p>
        </div>
      </div>

      {open && (
        <div onClick={e=>e.stopPropagation()} style={{marginTop:14,borderTop:`1px solid ${c.border}`,paddingTop:14}}>
          <p style={{margin:"0 0 8px",fontSize:12,color:"#d1d5db",lineHeight:1.65,fontFamily:"'Lora',serif"}}>{opp.description}</p>
          <p style={{margin:"0 0 10px",fontSize:11,color:"#9ca3af",fontFamily:"'DM Mono',monospace"}}><span style={{color:"#6b7280"}}>Requirements: </span>{opp.requirements}</p>
          {opp.match_reason && <p style={{margin:"0 0 10px",fontSize:11,color:c.text,fontFamily:"'DM Mono',monospace"}}>✦ {opp.match_reason}</p>}
          <div style={{display:"flex",gap:5,flexWrap:"wrap",marginBottom:12}}>
            {opp.tags?.map(t=><span key={t} style={{fontSize:9,color:"#4b5563",border:"1px solid #2d2d2d",padding:"2px 8px",borderRadius:20,fontFamily:"'DM Mono',monospace"}}>{t}</span>)}
          </div>
          <div style={{display:"flex",gap:7,flexWrap:"wrap"}}>
            <a href={opp.url} target="_blank" rel="noopener noreferrer"
              style={{fontSize:11,color:c.text,textDecoration:"none",border:`1px solid ${c.border}`,padding:"5px 13px",borderRadius:6,fontFamily:"'DM Mono',monospace"}}>Visit →</a>
            <button onClick={()=>onDraft(opp)}
              style={{fontSize:11,color:"#f0ede8",background:"#1f1f1f",border:"1px solid #2d2d2d",padding:"5px 13px",borderRadius:6,cursor:"pointer",fontFamily:"'DM Mono',monospace"}}>✍ Auto-fill App</button>
            <button onClick={()=>onSave(opp)}
              style={{fontSize:11,color:saved?"#4ade80":"#6b7280",background:"transparent",border:"1px solid #2d2d2d",padding:"5px 13px",borderRadius:6,cursor:"pointer",fontFamily:"'DM Mono',monospace"}}>
              {saved?"✓ Saved":"＋ Save"}</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Tag({bg,color,children}) {
  return <span style={{background:bg,color,fontSize:9,fontFamily:"'DM Mono',monospace",padding:"2px 7px",borderRadius:20,textTransform:"uppercase",letterSpacing:"0.1em"}}>{children}</span>;
}

function DraftModal({ opp, profile, essays, onClose }) {
  const [draft, setDraft]     = useState("");
  const [loading, setLoading] = useState(true);
  const [docType, setDocType] = useState("cover letter");
  const [copied, setCopied]   = useState(false);
  const c = TYPE_CLR[opp.type] || TYPE_CLR.scholarship;

  useEffect(() => { gen("cover letter"); }, []);

  async function gen(type) {
    setLoading(true); setDraft(""); setDocType(type);
    const profileBlob = profile.name
      ? `My details: name=${profile.name}, nationality=${profile.nationality}, university=${profile.university}, major=${profile.major}, GPA=${profile.gpa}/${profile.gpaScale}, research=${profile.researchInterests}, skills=${profile.skills}, experience=${profile.researchExperience}, awards=${profile.awards}, bio seed="${profile.personalStatement}"`
      : "International CS PhD applicant, strong AI/ML background.";
    const essayBlob = essays?.length
      ? "\n\nMy writing samples (match my voice):\n" + essays.map(e=>`[${e.label}]:\n${e.content.slice(0,700)}`).join("\n\n---\n\n")
      : "";
    try {
      const data = await callClaude({
        max_tokens: 1500,
        system: "You are an expert application coach for international graduate students. Write compelling, genuine, personalized documents using the student's real details. Return only the document text — no preamble, no labels.",
        messages: [{ role:"user", content:
          `Write a complete ${type} for:\nOpportunity: ${opp.name}\nOrg: ${opp.organization}\nDescription: ${opp.description}\nRequirements: ${opp.requirements}\n\n${profileBlob}${essayBlob}\n\nMake it specific, genuine, and ready to submit with minor edits. Match my writing voice from samples.`
        }],
      });
      setDraft(data.content?.find(b=>b.type==="text")?.text || "Could not generate.");
    } catch(e) { setDraft("Error: " + e.message); }
    setLoading(false);
  }

  return (
    <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.9)",zIndex:200,display:"flex",alignItems:"center",justifyContent:"center",padding:20}}>
      <div style={{background:"#0e0e0e",border:`1px solid ${c.border}`,borderRadius:16,width:"100%",maxWidth:720,maxHeight:"88vh",overflow:"hidden",display:"flex",flexDirection:"column"}}>
        <div style={{padding:"18px 22px 14px",borderBottom:"1px solid #1a1a1a"}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start"}}>
            <div>
              <p style={{margin:"0 0 2px",fontSize:10,color:c.text,fontFamily:"'DM Mono',monospace",textTransform:"uppercase",letterSpacing:"0.1em"}}>{opp.type} · {opp.organization}</p>
              <h3 style={{margin:"0 0 12px",fontFamily:"'Fraunces',serif",fontSize:15,color:"#f0ede8"}}>{opp.name}</h3>
            </div>
            <button onClick={onClose} style={{background:"none",border:"none",color:"#4b5563",cursor:"pointer",fontSize:18,padding:"0 0 0 12px"}}>✕</button>
          </div>
          <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
            {["cover letter","personal statement","email inquiry","research statement"].map(t=>(
              <button key={t} onClick={()=>gen(t)}
                style={{fontSize:11,fontFamily:"'DM Mono',monospace",padding:"4px 12px",borderRadius:20,border:"1px solid",cursor:"pointer",
                  background:docType===t?c.dot:"transparent", color:docType===t?"#0a0a0a":"#6b7280",
                  borderColor:docType===t?c.dot:"#2d2d2d", fontWeight:docType===t?700:400}}>
                {t}
              </button>
            ))}
          </div>
          {!profile.name && <p style={{margin:"10px 0 0",fontSize:11,color:"#fbbf24",fontFamily:"'DM Mono',monospace"}}>⚠ Fill your Profile for a fully personalized draft.</p>}
          {!essays?.length && <p style={{margin:"6px 0 0",fontSize:11,color:"#6b7280",fontFamily:"'DM Mono',monospace"}}>💡 Add writing samples in Train My AI for a draft that sounds like you.</p>}
        </div>
        <div style={{flex:1,overflow:"auto",padding:22}}>
          {loading
            ? <div style={{color:"#4b5563",fontFamily:"'DM Mono',monospace",fontSize:12,display:"flex",alignItems:"center",gap:10}}>
                <div style={{width:8,height:8,background:c.dot,borderRadius:"50%",animation:"pulse 1s infinite"}}/>
                Writing your personalized {docType}…
              </div>
            : <pre style={{margin:0,whiteSpace:"pre-wrap",fontFamily:"'Lora',serif",fontSize:13,color:"#d1d5db",lineHeight:1.75}}>{draft}</pre>
          }
        </div>
        <div style={{padding:"14px 22px",borderTop:"1px solid #1a1a1a"}}>
          <button onClick={()=>{navigator.clipboard.writeText(draft);setCopied(true);setTimeout(()=>setCopied(false),2000);}}
            style={{fontSize:12,fontFamily:"'DM Mono',monospace",color:copied?"#4ade80":"#f0ede8",background:"#1a1a1a",border:"1px solid #2d2d2d",padding:"8px 16px",borderRadius:6,cursor:"pointer"}}>
            {copied?"✓ Copied!":"Copy to clipboard"}
          </button>
        </div>
      </div>
    </div>
  );
}

function TrainPage({ essays, onSave }) {
  const [list, setList]           = useState(essays);
  const [label, setLabel]         = useState("Personal Statement");
  const [text, setText]           = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [voice, setVoice]         = useState(null);
  const [saved, setSaved]         = useState(false);

  async function analyzeVoice(samples) {
    if (!samples.length) return;
    setAnalyzing(true);
    try {
      const data = await callClaude({
        max_tokens: 600,
        system: 'Analyze writing samples and return ONLY a JSON object (no markdown): {"tone":"...","vocabulary":"...","sentence_style":"...","strengths":"...","recurring_themes":"...","tips_for_matching":"..."}. Each value is 1-2 sentences.',
        messages:[{role:"user",content:"Analyze my writing:\n\n"+samples.map(e=>`[${e.label}]:\n${e.content.slice(0,500)}`).join("\n\n---\n\n")}],
      });
      const raw = data.content?.find(b=>b.type==="text")?.text||"{}";
      try { setVoice(JSON.parse(raw.replace(/```json|```/g,"").trim())); } catch {}
    } catch {}
    setAnalyzing(false);
  }

  function add() {
    if (!text.trim()) return;
    const nl = [...list,{id:Date.now().toString(),label,content:text,addedAt:new Date().toLocaleDateString()}];
    setList(nl); setText(""); analyzeVoice(nl);
  }

  function remove(id) {
    const nl = list.filter(e=>e.id!==id);
    setList(nl);
    if (nl.length) analyzeVoice(nl); else setVoice(null);
  }

  function save() { onSave(list); setSaved(true); setTimeout(()=>setSaved(false),2000); }

  function exportData() {
    const all = {
      essays: list,
      exportedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(all, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "opportunityos-training.json"; a.click();
    URL.revokeObjectURL(url);
  }

  function importData(e) {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = JSON.parse(ev.target.result);
        const imported = data.essays || [];
        const merged = [...list, ...imported.filter(i => !list.find(l => l.id === i.id))];
        setList(merged);
        onSave(merged);
        analyzeVoice(merged);
        alert(`✓ Imported ${imported.length} writing samples!`);
      } catch { alert("Invalid file. Make sure it's an OpportunityOS export."); }
    };
    reader.readAsText(file);
  }

  return (
    <div style={{maxWidth:760,margin:"0 auto",padding:"32px 24px"}}>
      <h2 style={{margin:"0 0 6px",fontFamily:"'Fraunces',serif",fontSize:22,color:"#f0ede8"}}>Train My AI</h2>
      <p style={{margin:"0 0 24px",fontSize:12,color:"#4b5563",fontFamily:"'DM Mono',monospace"}}>
        Paste your real essays and writing samples. The AI learns your voice and writes applications that sound like <em style={{color:"#9ca3af"}}>you</em>.
      </p>

      {(voice||analyzing) && (
        <div style={{background:"#111827",border:"1px solid #1e3a5f",borderRadius:12,padding:18,marginBottom:24}}>
          <p style={{margin:"0 0 12px",fontSize:10,color:"#60a5fa",fontFamily:"'DM Mono',monospace",letterSpacing:"0.15em",textTransform:"uppercase"}}>✦ Your Writing Voice Profile</p>
          {analyzing
            ? <p style={{fontSize:12,color:"#4b5563",fontFamily:"'DM Mono',monospace"}}>Analyzing your writing…</p>
            : voice && <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
                {Object.entries(voice).map(([k,v])=>(
                  <div key={k} style={{gridColumn:["tips_for_matching","recurring_themes"].includes(k)?"span 2":"span 1"}}>
                    <p style={{margin:"0 0 3px",fontSize:9,color:"#4b5563",fontFamily:"'DM Mono',monospace",textTransform:"uppercase",letterSpacing:"0.1em"}}>{k.replace(/_/g," ")}</p>
                    <p style={{margin:0,fontSize:12,color:"#d1d5db",fontFamily:"'Lora',serif",lineHeight:1.5}}>{v}</p>
                  </div>
                ))}
              </div>
          }
        </div>
      )}

      <div style={{background:"#111",border:"1px solid #2d2d2d",borderRadius:12,padding:18,marginBottom:20}}>
        <p style={{margin:"0 0 10px",fontSize:10,color:"#4ade80",fontFamily:"'DM Mono',monospace",letterSpacing:"0.15em",textTransform:"uppercase"}}>Add Writing Sample</p>
        <div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:10}}>
          {ESSAY_TYPES.map(t=>(
            <button key={t} onClick={()=>setLabel(t)}
              style={{fontSize:11,fontFamily:"'DM Mono',monospace",padding:"4px 11px",borderRadius:20,border:"1px solid",cursor:"pointer",
                background:label===t?"#4ade80":"transparent",color:label===t?"#0a0a0a":"#6b7280",
                borderColor:label===t?"#4ade80":"#2d2d2d",fontWeight:label===t?700:400}}>
              {t}
            </button>
          ))}
        </div>
        <textarea value={text} onChange={e=>setText(e.target.value)}
          placeholder="Paste your essay, personal statement, cover letter, or any writing sample here…"
          rows={7}
          style={{width:"100%",background:"#0a0a0a",border:"1px solid #2d2d2d",borderRadius:8,padding:12,color:"#f0ede8",fontSize:12,fontFamily:"'DM Mono',monospace",resize:"vertical",lineHeight:1.7,boxSizing:"border-box"}}/>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginTop:10}}>
          <span style={{fontSize:10,color:"#2d2d2d",fontFamily:"'DM Mono',monospace"}}>{text.length} chars</span>
          <button onClick={add} disabled={!text.trim()}
            style={{background:text.trim()?"#4ade80":"#1a1a1a",color:text.trim()?"#0a0a0a":"#2d2d2d",border:"none",borderRadius:7,padding:"8px 20px",fontSize:12,fontFamily:"'DM Mono',monospace",fontWeight:700,cursor:text.trim()?"pointer":"default"}}>
            + Add Sample
          </button>
        </div>
      </div>

      {list.length > 0 && <>
        <p style={{margin:"0 0 10px",fontSize:10,color:"#6b7280",fontFamily:"'DM Mono',monospace",textTransform:"uppercase",letterSpacing:"0.1em"}}>{list.length} sample{list.length>1?"s":""}</p>
        <div style={{display:"flex",flexDirection:"column",gap:8,marginBottom:20}}>
          {list.map(e=>(
            <div key={e.id} style={{background:"#111",border:"1px solid #1f1f1f",borderRadius:10,padding:"14px 16px",display:"flex",justifyContent:"space-between",alignItems:"flex-start"}}>
              <div style={{flex:1}}>
                <div style={{display:"flex",gap:8,alignItems:"center",marginBottom:5}}>
                  <span style={{fontSize:10,color:"#818cf8",fontFamily:"'DM Mono',monospace",background:"#1a1a2e",border:"1px solid #2d2d5a",padding:"2px 8px",borderRadius:20}}>{e.label}</span>
                  <span style={{fontSize:10,color:"#2d2d2d",fontFamily:"'DM Mono',monospace"}}>{e.addedAt}</span>
                </div>
                <p style={{margin:0,fontSize:11,color:"#4b5563",fontFamily:"'DM Mono',monospace",lineHeight:1.5}}>{e.content.slice(0,120)}…</p>
              </div>
              <button onClick={()=>remove(e.id)} style={{background:"none",border:"none",color:"#374151",cursor:"pointer",fontSize:16,padding:"0 0 0 12px",flexShrink:0}}>✕</button>
            </div>
          ))}
        </div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}>
          <button onClick={save}
            style={{background:"#4ade80",color:"#0a0a0a",border:"none",borderRadius:8,padding:"12px 28px",fontSize:13,fontFamily:"'DM Mono',monospace",fontWeight:700,cursor:"pointer"}}>
            {saved?"✓ Saved!":"Save Samples →"}
          </button>
          <button onClick={exportData}
            style={{background:"transparent",color:"#818cf8",border:"1px solid #2d2d5a",borderRadius:8,padding:"12px 20px",fontSize:13,fontFamily:"'DM Mono',monospace",cursor:"pointer"}}>
            ↓ Export Backup
          </button>
          <label style={{background:"transparent",color:"#6b7280",border:"1px solid #2d2d2d",borderRadius:8,padding:"12px 20px",fontSize:13,fontFamily:"'DM Mono',monospace",cursor:"pointer"}}>
            ↑ Import Backup
            <input type="file" accept=".json" onChange={importData} style={{display:"none"}}/>
          </label>
        </div>
      </>}
      {!list.length && (
        <div style={{textAlign:"center",padding:"40px 20px",color:"#2d2d2d"}}>
          <div style={{fontSize:28,marginBottom:10}}>✍️</div>
          <p style={{fontSize:12,fontFamily:"'DM Mono',monospace"}}>No writing samples yet. Add one above.</p>
        </div>
      )}
    </div>
  );
}

function TrackerPage({ saved, onRemove, onStatus, onDraft, profile, essays }) {
  if (!saved.length) return (
    <div style={{textAlign:"center",padding:"80px 20px",maxWidth:500,margin:"0 auto"}}>
      <div style={{fontSize:36,marginBottom:14}}>📌</div>
      <p style={{color:"#4b5563",fontSize:13,fontFamily:"'DM Mono',monospace"}}>No saved opportunities yet.</p>
      <p style={{color:"#2d2d2d",fontSize:11,fontFamily:"'DM Mono',monospace"}}>Go to Search and click Save on any card.</p>
    </div>
  );
  return (
    <div style={{maxWidth:860,margin:"0 auto",padding:"28px 24px"}}>
      <h2 style={{margin:"0 0 6px",fontFamily:"'Fraunces',serif",fontSize:20,color:"#f0ede8"}}>Saved Opportunities</h2>
      <p style={{margin:"0 0 24px",fontSize:11,color:"#4b5563",fontFamily:"'DM Mono',monospace"}}>{saved.length} saved · track your progress</p>
      <div style={{display:"flex",flexDirection:"column",gap:10}}>
        {saved.map(item=>{
          const c=TYPE_CLR[item.type]||TYPE_CLR.scholarship;
          const sc=STATUS_CLR[item.status]||STATUS_CLR.Saved;
          return (
            <div key={item.id} style={{background:"#111",border:"1px solid #1f1f1f",borderRadius:12,padding:"16px 18px",display:"flex",gap:14,alignItems:"center",flexWrap:"wrap"}}>
              <div style={{flex:1,minWidth:160}}>
                <p style={{margin:"0 0 2px",fontSize:10,color:c.text,fontFamily:"'DM Mono',monospace"}}>{item.type} · {item.organization}</p>
                <p style={{margin:0,fontSize:13,fontFamily:"'Fraunces',serif",color:"#f0ede8"}}>{item.name}</p>
                <p style={{margin:"3px 0 0",fontSize:10,color:"#4b5563",fontFamily:"'DM Mono',monospace"}}>Due: {item.deadline}{item.amount?` · ${item.amount}`:""}</p>
              </div>
              <div style={{display:"flex",gap:6,alignItems:"center",flexWrap:"wrap"}}>
                <select value={item.status} onChange={e=>onStatus(item.id,e.target.value)}
                  style={{background:sc.bg,color:sc.text,border:`1px solid ${sc.border}`,borderRadius:6,padding:"5px 10px",fontSize:11,fontFamily:"'DM Mono',monospace",cursor:"pointer"}}>
                  {STATUSES.map(s=><option key={s}>{s}</option>)}
                </select>
                <button onClick={()=>onDraft(item)} style={{fontSize:11,color:"#f0ede8",background:"#1a1a1a",border:"1px solid #2d2d2d",padding:"5px 12px",borderRadius:6,cursor:"pointer",fontFamily:"'DM Mono',monospace"}}>✍ Draft</button>
                <a href={item.url} target="_blank" rel="noopener noreferrer" style={{fontSize:11,color:c.text,textDecoration:"none",border:`1px solid ${c.border}`,padding:"5px 12px",borderRadius:6,fontFamily:"'DM Mono',monospace"}}>Visit →</a>
                <button onClick={()=>onRemove(item.id)} style={{background:"none",border:"none",color:"#4b5563",cursor:"pointer",fontFamily:"'DM Mono',monospace",fontSize:11}}>✕</button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ProfilePage({ profile, onSave }) {
  const [form, setForm] = useState(profile);
  const [saved, setSaved] = useState(false);
  const set = (k,v) => setForm(f=>({...f,[k]:v}));

  const F = ({label,k,placeholder,textarea,half}) => (
    <div style={{display:"flex",flexDirection:"column",gap:5,gridColumn:half?"span 1":"span 2"}}>
      <label style={{fontSize:10,color:"#6b7280",fontFamily:"'DM Mono',monospace",letterSpacing:"0.08em",textTransform:"uppercase"}}>{label}</label>
      {textarea
        ? <textarea value={form[k]} onChange={e=>set(k,e.target.value)} placeholder={placeholder} rows={3}
            style={{background:"#111",border:"1px solid #2d2d2d",borderRadius:7,padding:"8px 12px",color:"#f0ede8",fontSize:12,fontFamily:"'DM Mono',monospace",resize:"vertical",lineHeight:1.6}}/>
        : <input value={form[k]} onChange={e=>set(k,e.target.value)} placeholder={placeholder}
            style={{background:"#111",border:"1px solid #2d2d2d",borderRadius:7,padding:"8px 12px",color:"#f0ede8",fontSize:12,fontFamily:"'DM Mono',monospace"}}/>
      }
    </div>
  );
  const Sec = ({label}) => (
    <div style={{gridColumn:"span 2",marginTop:12,paddingBottom:8,borderBottom:"1px solid #1a1a1a"}}>
      <span style={{fontSize:10,color:"#4ade80",fontFamily:"'DM Mono',monospace",letterSpacing:"0.15em",textTransform:"uppercase"}}>{label}</span>
    </div>
  );

  return (
    <div style={{maxWidth:760,margin:"0 auto",padding:"32px 24px"}}>
      <h2 style={{margin:"0 0 6px",fontFamily:"'Fraunces',serif",fontSize:22,color:"#f0ede8"}}>Your Profile</h2>
      <p style={{margin:"0 0 24px",fontSize:12,color:"#4b5563",fontFamily:"'DM Mono',monospace"}}>Fill this in once — the AI uses it to find matching opportunities and personalize your applications.</p>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14}}>
        <Sec label="Personal"/>
        <F k="name" label="Full Name" placeholder="Your full name" half/>
        <F k="email" label="Email" placeholder="you@university.edu" half/>
        <F k="nationality" label="Nationality" placeholder="e.g. Nigeria, India, Brazil" half/>
        <F k="currentCountry" label="Studying In" placeholder="e.g. United States" half/>
        <F k="visaStatus" label="Visa Status" placeholder="F-1 Student Visa" half/>
        <F k="languages" label="Languages" placeholder="English, French…" half/>
        <Sec label="Academic"/>
        <F k="university" label="University" placeholder="Your university" half/>
        <F k="major" label="Major" placeholder="Computer Science" half/>
        <F k="degree" label="Current Degree" placeholder="Bachelor's / Master's" half/>
        <F k="gradYear" label="Graduation Year" placeholder="2025" half/>
        <F k="gpa" label="GPA" placeholder="3.8" half/>
        <F k="gpaScale" label="GPA Scale" placeholder="4.0" half/>
        <F k="targetDegree" label="Target Degree" placeholder="PhD" half/>
        <F k="targetField" label="Target Field" placeholder="CS / AI / ML" half/>
        <Sec label="Experience"/>
        <F k="researchInterests" label="Research Interests" placeholder="AI, NLP, Computer Vision…" textarea/>
        <F k="researchExperience" label="Research Experience" placeholder="Lab, role, publications…" textarea/>
        <F k="workExperience" label="Work Experience" placeholder="Company, role, what you built…" textarea/>
        <F k="skills" label="Technical Skills" placeholder="Python, PyTorch, C++…"/>
        <F k="awards" label="Awards & Honors" placeholder="Dean's list, hackathons…"/>
        <Sec label="Writing"/>
        <F k="personalStatement" label="Personal Statement Seed" placeholder="Paste a draft or key points — the AI uses this as a starting point." textarea/>
      </div>
      <button onClick={()=>{onSave(form);setSaved(true);setTimeout(()=>setSaved(false),2500);}}
        style={{marginTop:24,background:"#4ade80",color:"#0a0a0a",border:"none",borderRadius:8,padding:"12px 28px",fontSize:13,fontFamily:"'DM Mono',monospace",fontWeight:700,cursor:"pointer"}}>
        {saved?"✓ Saved!":"Save Profile →"}
      </button>
    </div>
  );
}

// ── Main App ──────────────────────────────────────────────────────────────────
export default function App() {
  const [page, setPage]   = useState("search");
  const [profile, setProfile] = useState(()=>{ try{return JSON.parse(localStorage.getItem(SK_PROFILE))||DEFAULT_PROFILE;}catch{return DEFAULT_PROFILE;} });
  const [saved,   setSaved]   = useState(()=>{ try{return JSON.parse(localStorage.getItem(SK_SAVED))||[];}catch{return[];} });
  const [essays,  setEssays]  = useState(()=>{ try{return JSON.parse(localStorage.getItem(SK_ESSAYS))||[];}catch{return[];} });

  const [opps,    setOpps]    = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [query,   setQuery]   = useState("");
  const [lastQuery, setLastQuery] = useState("");
  const [history, setHistory] = useState([]);
  const [draft,   setDraft]   = useState(null);
  const [filter,  setFilter]  = useState("all");
  const [preFilters, setPreFilters] = useState({type:"Any Type", level:"Any Level", timing:"Any Timing", intl:"All", phd:"Any"});
  const [error,   setError]   = useState("");
  const [toast,   setToast]   = useState("");
  const profileComplete = !!(profile.name && profile.university && profile.gpa);

  useEffect(()=>{ localStorage.setItem(SK_PROFILE, JSON.stringify(profile)); }, [profile]);
  useEffect(()=>{ localStorage.setItem(SK_SAVED,   JSON.stringify(saved));   }, [saved]);
  useEffect(()=>{ localStorage.setItem(SK_ESSAYS,  JSON.stringify(essays));  }, [essays]);

  function showToast(msg) { setToast(msg); setTimeout(()=>setToast(""),2200); }

  async function doSearch(q, isLoadMore = false) {
    if (!q.trim()) return;
    if (isLoadMore) setLoadingMore(true);
    else { setLoading(true); setOpps([]); setError(""); }

    const existingNames = opps.map(o=>o.name).join(", ");
    const filterDesc = [
      preFilters.type !== "Any Type" ? `type: ${preFilters.type}` : "",
      preFilters.level !== "Any Level" ? `level: ${preFilters.level}` : "",
      preFilters.timing !== "Any Timing" ? `timing: ${preFilters.timing}` : "",
      preFilters.intl !== "All" ? preFilters.intl : "",
      preFilters.phd !== "Any" ? preFilters.phd : "",
    ].filter(Boolean).join(", ");
    const searchMsg = isLoadMore
      ? `Find 10 MORE opportunities. Already found: ${existingNames}. Do not repeat any. Find different ones for: ${q}${filterDesc ? ` (filters: ${filterDesc})` : ""}`
      : `${q}${filterDesc ? ` — filters: ${filterDesc}` : ""}`;

    const userMsg = { role:"user", content: searchMsg };
    const newHistory = isLoadMore ? [...history, userMsg] : [userMsg];

    try {
      const data = await callClaude({
        max_tokens: 4000,
        system: makePrompt(profile, essays),
        messages: newHistory,
      });

      // Collect all text from response (web search uses multiple blocks)
      const allText = (data.content||[]).filter(b=>b.type==="text").map(b=>b.text).join("");
      let parsed = extractJSON(allText);

      // Retry if we got prose instead of JSON
      if (!parsed) {
        const fixData = await callClaude({
          max_tokens: 4000,
          system: "Convert the following content into a valid JSON array of opportunity objects. Each must have: id, name, type (scholarship|fellowship|internship), organization, amount, deadline, international, phd_relevant, summer, description, requirements, url, tags, match_reason. Return ONLY the JSON array starting with [ and ending with ].",
          messages: [{ role:"user", content: allText.slice(0,3000) }],
        });
        const fixText = (fixData.content||[]).filter(b=>b.type==="text").map(b=>b.text).join("");
        parsed = extractJSON(fixText);
      }

      if (parsed && parsed.length) {
        // Deduplicate by name
        const allOpps = isLoadMore
          ? [...opps, ...parsed.filter(p => !opps.find(o=>o.name===p.name))]
          : parsed;
        setOpps(allOpps);
        setHistory([...newHistory, { role:"assistant", content: allText }]);
        setLastQuery(q);
        if (isLoadMore) showToast(`+${parsed.length} more loaded`);
      } else {
        setError("No results found. Try rephrasing your search.");
      }
    } catch(e) {
      if (e.message.includes("Failed to fetch") || e.message.includes("NetworkError") || e.message.includes("CORS")) {
        setError("Cannot reach Ollama. Make sure it\'s running: open a terminal and run:  OLLAMA_ORIGINS=* ollama serve");
      } else {
        setError(e.message);
      }
    }

    setLoading(false);
    setLoadingMore(false);
    setQuery("");
  }

  function toggleSave(opp) {
    setSaved(s => s.find(x=>x.id===opp.id)
      ? s.filter(x=>x.id!==opp.id)
      : [...s, {...opp, status:"Saved", savedAt:Date.now()}]
    );
  }

  const filtered = filter==="all" ? opps : opps.filter(o=>o.type===filter);

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Fraunces:ital,wght@0,400;0,600;0,700;1,400&family=DM+Mono:wght@300;400;500&family=Lora:ital@0;1&display=swap');
        *{box-sizing:border-box;margin:0;padding:0;}
        body{background:#0a0a0a;}
        input,textarea,select{outline:none;}
        input:focus,textarea:focus{border-color:#4ade80!important;}
        ::-webkit-scrollbar{width:4px;} ::-webkit-scrollbar-thumb{background:#2d2d2d;border-radius:2px;}
        @keyframes pulse{0%,100%{opacity:1}50%{opacity:.3}}
        @keyframes fadeUp{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:translateY(0)}}
        @keyframes slideIn{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:translateY(0)}}
        .card-grid{display:grid;grid-template-columns:1fr;gap:10px;}
        @media(min-width:640px){.card-grid{grid-template-columns:1fr 1fr;}}
      `}</style>

      <div style={{minHeight:"100vh",background:"#0a0a0a",color:"#f0ede8",fontFamily:"'DM Mono',monospace"}}>

        {/* Toast */}
        {toast && (
          <div style={{position:"fixed",top:16,left:"50%",transform:"translateX(-50%)",background:"#1a2a1a",border:"1px solid #2d5a2d",color:"#4ade80",padding:"8px 18px",borderRadius:20,fontSize:12,fontFamily:"'DM Mono',monospace",zIndex:300,animation:"slideIn 0.2s ease"}}>
            {toast}
          </div>
        )}

        {/* Nav */}
        <nav style={{borderBottom:"1px solid #1a1a1a",padding:"0 24px",display:"flex",alignItems:"center",position:"sticky",top:0,background:"#0a0a0a",zIndex:50}}>
          <div style={{flex:1,display:"flex",alignItems:"center",gap:8,padding:"14px 0"}}>
            <span style={{fontFamily:"'Fraunces',serif",fontSize:16,fontWeight:700,color:"#f0ede8"}}>OpportunityOS</span>
            <span style={{fontSize:9,color:"#4ade80",letterSpacing:"0.15em",textTransform:"uppercase"}}>intl</span>
          </div>
          <div style={{display:"flex",overflowX:"auto",scrollbarWidth:"none"}}>
            {[
              ["search","🔍 Search"],
              ["tracker",`📌 Saved${saved.length?` (${saved.length})`:""}`],
              ["train",`✍ Train${essays.length?` (${essays.length})`:""}` ],
              ["profile","👤 Profile"],
            ].map(([p,label])=>(
              <button key={p} onClick={()=>setPage(p)}
                style={{background:"none",border:"none",borderBottom:page===p?"2px solid #4ade80":"2px solid transparent",
                  color:page===p?"#f0ede8":"#4b5563",padding:"14px 14px",fontSize:11,fontFamily:"'DM Mono',monospace",
                  cursor:"pointer",whiteSpace:"nowrap"}}>
                {label}
              </button>
            ))}
          </div>
        </nav>

        {/* Search Page */}
        {page==="search" && <>
          <div style={{borderBottom:"1px solid #1a1a1a",padding:"20px 24px 0"}}>
            <div style={{maxWidth:860,margin:"0 auto"}}>
              {!profileComplete && (
                <div style={{background:"#1f1a00",border:"1px solid #3d3500",borderRadius:8,padding:"10px 14px",marginBottom:16}}>
                  <span style={{fontSize:11,color:"#fbbf24",fontFamily:"'DM Mono',monospace"}}>
                    ⚡ Complete your{" "}
                    <button onClick={()=>setPage("profile")} style={{color:"#fbbf24",background:"none",border:"none",cursor:"pointer",fontFamily:"'DM Mono',monospace",textDecoration:"underline",fontSize:11}}>Profile</button>
                    {" "}and add{" "}
                    <button onClick={()=>setPage("train")} style={{color:"#fbbf24",background:"none",border:"none",cursor:"pointer",fontFamily:"'DM Mono',monospace",textDecoration:"underline",fontSize:11}}>writing samples</button>
                    {" "}for personalized results & auto-filled applications
                  </span>
                </div>
              )}
              {/* Pre-search filters */}
              <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:12}}>
                {Object.entries(FILTER_OPTIONS).map(([key, opts]) => (
                  <div key={key} style={{display:"flex",flexDirection:"column",gap:3}}>
                    <span style={{fontSize:9,color:"#4b5563",fontFamily:"'DM Mono',monospace",textTransform:"uppercase",letterSpacing:"0.08em"}}>
                      {key==="intl"?"Eligibility":key==="timing"?"Timing":key==="type"?"Type":key==="phd"?"PhD":  "Level"}
                    </span>
                    <select value={preFilters[key]} onChange={e=>setPreFilters(f=>({...f,[key]:e.target.value}))}
                      style={{background:"#111",border:"1px solid #2d2d2d",borderRadius:6,padding:"5px 10px",color:"#f0ede8",fontSize:11,fontFamily:"'DM Mono',monospace",cursor:"pointer"}}>
                      {opts.map(o=><option key={o}>{o}</option>)}
                    </select>
                  </div>
                ))}
                <div style={{display:"flex",flexDirection:"column",gap:3}}>
                  <span style={{fontSize:9,color:"#4b5563",fontFamily:"'DM Mono',monospace",textTransform:"uppercase",letterSpacing:"0.08em"}}>&nbsp;</span>
                  <button onClick={()=>setPreFilters({type:"Any Type",level:"Any Level",timing:"Any Timing",intl:"All",phd:"Any"})}
                    style={{background:"none",border:"1px solid #2d2d2d",color:"#4b5563",borderRadius:6,padding:"5px 10px",fontSize:11,fontFamily:"'DM Mono',monospace",cursor:"pointer"}}>
                    Reset
                  </button>
                </div>
              </div>

              <div style={{display:"flex",gap:8,marginBottom:14}}>
                <input value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>e.key==="Enter"&&doSearch(query)}
                  placeholder="e.g. scholarships for international students in CS…"
                  style={{flex:1,background:"#111",border:"1px solid #2d2d2d",borderRadius:8,padding:"10px 14px",color:"#f0ede8",fontSize:13,fontFamily:"'DM Mono',monospace",transition:"border-color 0.15s"}}/>
                <button onClick={()=>doSearch(query)} disabled={loading}
                  style={{background:"#4ade80",color:"#0a0a0a",border:"none",borderRadius:8,padding:"10px 18px",fontSize:13,fontFamily:"'DM Mono',monospace",fontWeight:700,cursor:"pointer",whiteSpace:"nowrap",opacity:loading?0.7:1}}>
                  {loading?"…":"Search"}
                </button>
              </div>
              <div style={{display:"flex",gap:7,overflowX:"auto",paddingBottom:18,scrollbarWidth:"none"}}>
                {PRESETS.map(p=>(
                  <button key={p.label} onClick={()=>doSearch(p.query)} disabled={loading}
                    style={{background:"#111",border:"1px solid #2d2d2d",color:"#9ca3af",borderRadius:20,padding:"5px 13px",fontSize:11,fontFamily:"'DM Mono',monospace",cursor:"pointer",whiteSpace:"nowrap",display:"flex",alignItems:"center",gap:5}}>
                    {p.icon} {p.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div style={{maxWidth:860,margin:"0 auto",padding:"20px 24px 60px"}}>
            {error && <p style={{color:"#f87171",fontSize:11,marginBottom:14,fontFamily:"'DM Mono',monospace"}}>{error}</p>}

            {loading && (
              <div style={{animation:"fadeUp 0.3s ease"}}>
                {[1,2,3,4,5].map(i=>(
                  <div key={i} style={{background:"#111",border:"1px solid #1a1a1a",borderRadius:12,height:86,marginBottom:10,opacity:1-i*0.15}}>
                    <div style={{height:2,background:"linear-gradient(90deg,#1a2a1a,transparent)",borderRadius:"12px 12px 0 0"}}/>
                  </div>
                ))}
                <p style={{color:"#4b5563",fontSize:10,textAlign:"center",marginTop:6,fontFamily:"'DM Mono',monospace"}}>Searching the web for real opportunities…</p>
              </div>
            )}

            {!loading && opps.length > 0 && (
              <div style={{animation:"fadeUp 0.4s ease"}}>
                <div style={{display:"flex",gap:6,marginBottom:18,alignItems:"center",flexWrap:"wrap"}}>
                  <span style={{fontSize:10,color:"#4b5563",marginRight:4}}>Filter:</span>
                  {["all","scholarship","fellowship","internship"].map(f=>(
                    <button key={f} onClick={()=>setFilter(f)}
                      style={{fontSize:10,fontFamily:"'DM Mono',monospace",padding:"3px 11px",borderRadius:20,border:"1px solid",cursor:"pointer",
                        background:filter===f?"#f0ede8":"transparent",color:filter===f?"#0a0a0a":"#6b7280",borderColor:filter===f?"#f0ede8":"#2d2d2d"}}>
                      {f}{filter===f?` (${filtered.length})`:""}
                    </button>
                  ))}
                  <span style={{marginLeft:"auto",fontSize:10,color:"#2d2d2d",fontFamily:"'DM Mono',monospace"}}>{opps.length} loaded</span>
                </div>

                <div className="card-grid">
                  {filtered.map((opp,i)=>(
                    <div key={opp.id||i} style={{animation:`fadeUp 0.3s ease ${i*0.03}s both`}}>
                      <OppCard opp={opp} onDraft={setDraft} onSave={toggleSave} savedIds={saved.map(s=>s.id)}/>
                    </div>
                  ))}
                </div>

                {/* Load More */}
                <div style={{display:"flex",justifyContent:"center",marginTop:24}}>
                  <button onClick={()=>doSearch(lastQuery, true)} disabled={loadingMore}
                    style={{background:"#111",border:"1px solid #2d2d2d",color:loadingMore?"#4b5563":"#f0ede8",borderRadius:8,padding:"10px 28px",fontSize:12,fontFamily:"'DM Mono',monospace",cursor:loadingMore?"default":"pointer",display:"flex",alignItems:"center",gap:8}}>
                    {loadingMore
                      ? <><div style={{width:8,height:8,background:"#4ade80",borderRadius:"50%",animation:"pulse 1s infinite"}}/>Loading more…</>
                      : "↓ Load More Opportunities"
                    }
                  </button>
                </div>
              </div>
            )}

            {!loading && opps.length===0 && (
              <div style={{textAlign:"center",padding:"70px 20px"}}>
                <div style={{fontSize:30,marginBottom:12}}>🔭</div>
                <p style={{color:"#4b5563",fontSize:12,marginBottom:5,fontFamily:"'DM Mono',monospace"}}>No opportunities loaded yet.</p>
                <p style={{color:"#2d2d2d",fontSize:10,fontFamily:"'DM Mono',monospace"}}>Try a preset or search above.</p>
              </div>
            )}
          </div>
        </>}

        {page==="tracker" && <TrackerPage saved={saved} onRemove={id=>setSaved(s=>s.filter(x=>x.id!==id))} onStatus={(id,status)=>setSaved(s=>s.map(x=>x.id===id?{...x,status}:x))} onDraft={setDraft} profile={profile} essays={essays}/>}
        {page==="train"   && <TrainPage essays={essays} onSave={e=>{setEssays(e);localStorage.setItem(SK_ESSAYS,JSON.stringify(e));}}/>}
        {page==="profile" && <ProfilePage profile={profile} onSave={p=>{setProfile(p);setHistory([]);setPage("search");}}/>}
      </div>

      {draft && <DraftModal opp={draft} profile={profile} essays={essays} onClose={()=>setDraft(null)}/>}
    </>
  );
}