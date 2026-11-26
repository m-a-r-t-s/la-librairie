# Shared proxy settings for the gateway locations in default.conf
proxy_http_version 1.1;
proxy_set_header Host $host;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;
# The Authorization header is passed through unchanged (the gateway and services check the token)
# AI requests can take up to 35 s at the gateway; leave room for that
proxy_connect_timeout 5s;
proxy_read_timeout 60s;
proxy_send_timeout 60s;
