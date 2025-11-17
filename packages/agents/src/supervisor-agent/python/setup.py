from setuptools import setup, find_packages

setup(
    name="supervisor-agent",
    version="1.0.0",
    description="Supervisor Agent for AgentCore Service Desk System",
    packages=find_packages(where="src"),
    package_dir={"": "src"},
    python_requires=">=3.11,<4.0",
    install_requires=[
        "boto3>=1.34.0",
        "pydantic>=2.5.0",
        "aiohttp>=3.9.0",
        "python-json-logger>=2.0.7",
    ],
    extras_require={
        "dev": [
            "pytest>=7.4.0",
            "pytest-asyncio>=0.21.0",
            "moto>=4.2.0",
        ]
    },
)
