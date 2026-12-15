"""HTTP routes (thin: validate, authorize via dependencies, delegate to app.services)."""

from app.routes import account, assessments, public, routines, sharing

ROUTERS = (public.router, account.router, assessments.router, routines.router, sharing.router)

__all__ = ["ROUTERS"]
