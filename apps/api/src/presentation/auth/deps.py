from uuid import UUID

from fastapi import HTTPException, Request, status

from domain.auth.tokens import JWTError, decode_token
from infrastructure.auth.models import Athlete
from infrastructure.auth.repo import AthleteRepo
from infrastructure.auth.settings import settings


async def get_current_athlete(request: Request) -> Athlete:
    token = request.cookies.get("access_token")
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="missing access token")
    return await athlete_from_access_token(token)


async def athlete_from_access_token(token: str) -> Athlete:
    """The athlete an access token names; refresh tokens are not accepted here."""
    try:
        claims = decode_token(token, settings.jwt_secret)
        athlete_id = UUID(str(claims["sub"]))
    except (JWTError, KeyError, ValueError) as error:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="invalid access token"
        ) from error
    if claims.get("type") != "access":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="invalid access token"
        )
    athlete = await AthleteRepo().get_by_id(athlete_id)
    if not athlete:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="athlete not found")
    return athlete
