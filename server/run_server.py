import uvicorn

from app.config import settings

if __name__ == "__main__":
    kwargs = {}
    if settings.ssl_certfile and settings.ssl_keyfile:
        kwargs = {"ssl_certfile": settings.ssl_certfile,
                  "ssl_keyfile": settings.ssl_keyfile}
    uvicorn.run(
        "app.main:app",
        host=settings.host,
        port=settings.port,
        reload=settings.environment == "development",
        **kwargs,
    )
