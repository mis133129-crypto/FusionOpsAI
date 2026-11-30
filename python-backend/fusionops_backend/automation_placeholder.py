"""Architectural placeholder for future authorized Playwright automation.

Phase 4 Boundary:
- No browser is launched.
- No Oracle login, cookie inspection, MFA bypass, or unlock automation exists.
- All future browser automation must require explicit operator confirmation,
  per-action audit logging, and authorized OAuth/session boundaries.
"""

from dataclasses import asdict, dataclass


@dataclass(frozen=True)
class PlaywrightPlaceholderStatus:
    implemented: bool = False
    browser_launched: bool = False
    status: str = "Not Configured (Placeholder Only)"
    requires_explicit_user_confirmation: bool = True
    allowed_in_phase4: bool = False


def get_playwright_placeholder_info() -> dict[str, object]:
    """Return static architectural metadata without importing or launching Playwright."""
    info = asdict(PlaywrightPlaceholderStatus())
    return {
        "implemented": info["implemented"],
        "browserLaunched": info["browser_launched"],
        "status": info["status"],
        "requiresExplicitUserConfirmation": info["requires_explicit_user_confirmation"],
        "allowedInPhase4": info["allowed_in_phase4"],
    }
