// Supabase Edge Function: GLITCH RUNTIME Release API
// Routes:
//   GET  /releases/:gameId/:channel/latest      -> Returns signed release manifest JSON
//   GET  /packages/:gameId/:version/*relPath    -> Streams verified file from Supabase Storage
//   POST /diagnostics                           -> Records client update / rollback telemetry

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function isSafePath(rel: string): boolean {
  if (!rel || rel.length > 240 || rel.includes('..') || rel.includes('\\') || rel.startsWith('/')) {
    return false;
  }
  return true;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  );

  const url = new URL(req.url);
  const parts = url.pathname.replace(/^\/+|\/+$/g, '').split('/');
  const idx = parts.indexOf('release-api');
  const route = idx >= 0 ? parts.slice(idx + 1) : parts;

  // 1. GET /releases/:gameId/:channel/latest
  if (req.method === 'GET' && route[0] === 'releases' && route[3] === 'latest') {
    const gameId = route[1];
    const channel = route[2];
    if (!['stable', 'beta'].includes(channel)) {
      return new Response(JSON.stringify({ error: 'Invalid channel' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data, error } = await supabase
      .from('releases')
      .select('manifest_json, signature, allow_rollback')
      .eq('game_id', gameId)
      .eq('release_channel', channel)
      .eq('status', 'published')
      .order('published_at', { ascending: false })
      .limit(1)
      .single();

    if (error || !data) {
      return new Response(JSON.stringify({ error: 'Release not found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const manifest = { ...data.manifest_json, signature: data.signature };
    return new Response(JSON.stringify(manifest), {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      },
    });
  }

  // 2. GET /packages/:gameId/:version/*relPath
  if (req.method === 'GET' && route[0] === 'packages' && route.length >= 4) {
    const gameId = route[1];
    const version = route[2];
    const relPath = route.slice(3).join('/');

    if (!isSafePath(relPath)) {
      return new Response(JSON.stringify({ error: 'Invalid path' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const objectPath = `${gameId}/${version}/${relPath}`;
    const { data, error } = await supabase.storage.from('game-packages').download(objectPath);
    if (error || !data) {
      return new Response(JSON.stringify({ error: 'File not found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(data, {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/octet-stream',
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  }

  // 3. POST /diagnostics
  if (req.method === 'POST' && route[0] === 'diagnostics') {
    const body = await req.json();
    const { error } = await supabase.from('update_diagnostics').insert({
      game_id: String(body.gameId || 'glitch-run'),
      from_version: body.fromVersion || null,
      target_version: body.targetVersion || null,
      phase: String(body.phase || 'UNKNOWN'),
      outcome: String(body.outcome || 'FAILED'),
      error_message: body.errorMessage ? String(body.errorMessage).slice(0, 500) : null,
      runtime_version: String(body.runtimeVersion || '1.0.0'),
      platform: String(body.platform || 'unknown'),
    });

    return new Response(JSON.stringify({ ok: !error }), {
      status: error ? 400 : 201,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  return new Response(JSON.stringify({ error: 'Not found' }), {
    status: 404,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});
