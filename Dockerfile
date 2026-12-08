# Phone relay (supabase/functions/phone-stream) as an always-on container, e.g. Google Cloud Run.
#
# Same code as the Supabase Edge Function, run by plain Deno. Moving it off Supabase Edge removes
# the 150 s connection limit and the ~2 s CPU budget per call. See docs/CLOUD_RUN.md.
FROM denoland/deno:2.9.8

WORKDIR /app
COPY supabase/functions/_shared ./supabase/functions/_shared
COPY supabase/functions/phone-stream ./supabase/functions/phone-stream
RUN deno cache supabase/functions/phone-stream/index.ts

# Deno.serve listens on 8000; Cloud Run is told to send traffic there (--port 8000).
EXPOSE 8000
USER deno
CMD ["run", "--allow-net", "--allow-env", "supabase/functions/phone-stream/index.ts"]
