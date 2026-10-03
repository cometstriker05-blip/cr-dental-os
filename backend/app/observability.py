"""Crash reports to Sentry, switched on by setting SENTRY_DSN.

Reports carry the stack trace only: no request bodies, headers, query strings,
user identity or the values of local variables, any of which could hold
patient details.
"""
import os

_REQUEST_KEYS_DROPPED = ("data", "query_string", "cookies", "headers", "env")


def scrub_event(event: dict, hint: dict | None = None) -> dict:
    request = event.get("request") or {}
    for key in _REQUEST_KEYS_DROPPED:
        request.pop(key, None)
    if request.get("url"):
        request["url"] = request["url"].split("?")[0]
    event.pop("user", None)
    return event


def init_sentry() -> bool:
    dsn = os.getenv("SENTRY_DSN")
    if not dsn:
        return False
    import sentry_sdk

    sentry_sdk.init(
        dsn=dsn,
        environment=os.getenv("VERCEL_ENV", "development"),
        # Newer SDKs collect most of this by default; switch every category
        # off explicitly, and keep the older equivalents as a second guard.
        data_collection={
            "user_info": False,
            # Key-value categories take {"mode": "off"}; a bare False is read
            # as "use the default", which collects.
            "cookies": {"mode": "off"},
            "http_headers": {"request": {"mode": "off"}},
            "http_bodies": [],
            "url_query_params": {"mode": "off"},
            "database_query_data": False,
            "stack_frame_variables": False,
            "graphql": {"document": False, "variables": False},
            "gen_ai": {"inputs": False, "outputs": False},
        },
        send_default_pii=False,
        include_local_variables=False,
        max_request_body_size="never",
        # Errors only; 4xx responses are normal use and aren't reported.
        traces_sample_rate=0,
        before_send=scrub_event,
    )
    return True
