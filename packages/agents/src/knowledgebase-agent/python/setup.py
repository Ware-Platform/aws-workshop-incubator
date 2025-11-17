from setuptools import setup, find_packages

setup(
    name="knowledgebase-agent",
    version="1.0.0",
    description="Knowledgebase Agent for Confluence knowledge base search",
    packages=find_packages(where="src"),
    package_dir={"": "src"},
    python_requires=">=3.11",
    install_requires=[
        "strands-agents>=0.1.0",
        "boto3>=1.34.0",
        "aws-agentcore-runtime>=0.1.0",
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
