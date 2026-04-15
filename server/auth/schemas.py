from pydantic import BaseModel, EmailStr


class RegisterRequest(BaseModel):
    name:     str
    email:    EmailStr
    password: str


class LoginRequest(BaseModel):
    email:    EmailStr
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type:   str = "bearer"


class UserInfo(BaseModel):
    id:    int
    name:  str
    email: str
