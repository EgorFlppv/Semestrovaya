import os
import logging
from typing import Optional, Dict, Any

import jwt
from jwt import PyJWKClient
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials

logger = logging.getLogger(__name__)
security = HTTPBearer(auto_error=False)

AUTH_ENABLED = os.getenv("AUTH_ENABLED", "false").lower() == "true"
KC_ISSUER = os.getenv("KC_ISSUER", "")
KC_AUDIENCE = os.getenv("KC_AUDIENCE", "")
KC_JWKS_URL = os.getenv("KC_JWKS_URL", "")


class KeycloakValidator:
    def __init__(self):
        self._jwks: Optional[PyJWKClient] = None
        if AUTH_ENABLED:
            if not KC_JWKS_URL:
                raise RuntimeError("AUTH_ENABLED=true, но KC_JWKS_URL не задан")
            self._jwks = PyJWKClient(KC_JWKS_URL, cache_keys=True)

    def __call__(
        self,
        credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
    ) -> Dict[str, Any]:
        if not AUTH_ENABLED:
            return {"sub": "dev-user", "preferred_username": "dev"}

        if credentials is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Отсутствует Bearer токен",
                headers={"WWW-Authenticate": "Bearer"},
            )

        token = credentials.credentials
        try:
            signing_key = self._jwks.get_signing_key_from_jwt(token)
            payload = jwt.decode(
                token,
                signing_key.key,
                algorithms=["RS256"],
                issuer=KC_ISSUER,
                audience=KC_AUDIENCE,
                options={"verify_exp": True},
            )
        except jwt.ExpiredSignatureError:
            logger.warning("Истёкший токен от %s", credentials)
            raise HTTPException(status_code=401, detail="Токен просрочен")
        except jwt.InvalidTokenError as e:
            logger.warning("Нвалидный токен: %s", e)
            raise HTTPException(status_code=401, detail=f"Невалидный токен: {e}")

        logger.info("Авторизован пользователь: %s", payload.get("preferred_username", payload.get("sub")))
        return payload


get_current_user = KeycloakValidator()