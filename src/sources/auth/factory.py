"""Factory for database auth strategies."""

from __future__ import annotations

from src.sources.auth.aws_iam import AWSIAMAuth
from src.sources.auth.azure_ad import AzureADTokenAuth
from src.sources.auth.client_certificate import ClientCertificateAuth
from src.sources.auth.gcp_service_account import GCPServiceAccountAuth
from src.sources.auth.username_password import UsernamePasswordAuth


def build_auth_strategy(auth_type: str):
    strategies = {
        "username_password": UsernamePasswordAuth,
        "azure_ad_token": AzureADTokenAuth,
        "aws_iam": AWSIAMAuth,
        "gcp_service_account": GCPServiceAccountAuth,
        "client_certificate": ClientCertificateAuth,
    }
    try:
        return strategies[auth_type]()
    except KeyError as exc:
        raise ValueError(f"Unsupported auth_type: {auth_type}") from exc

