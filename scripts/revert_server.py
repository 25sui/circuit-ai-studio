#!/usr/bin/env python3
import re

with open('server/index.ts', 'r', encoding='utf-8') as f:
    lines = f.readlines()

content = ''.join(lines)

# 1. 移除 generateFallbackCircuit 函数及其前面的注释行
comment_idx = content.find('// ============= 本地 fallback 电路生成 =============')
if comment_idx > 0:
    fn_start = content.find('function generateFallbackCircuit', comment_idx)
    if fn_start > 0:
        brace_count = 0
        in_fn = False
        fn_end = -1
        for i in range(fn_start, len(content)):
            if content[i] == '{':
                brace_count += 1
                in_fn = True
            if content[i] == '}':
                brace_count -= 1
                if in_fn and brace_count == 0:
                    fn_end = i
                    break
        if fn_end > 0:
            next_comment = content.find('/**', fn_end)
            remove_end = next_comment if next_comment > 0 else fn_end + 1
            print(f"Removing generateFallbackCircuit: chars {comment_idx} to {remove_end}")
            content = content[:comment_idx] + '\n\n' + content[remove_end:]

# 2. 还原 /api/ai/chat 端点 - 移除 aiFailed 逻辑
# 找到端点开始位置
chat_idx = content.find('app.post("/api/ai/chat"')
if chat_idx > 0:
    # 找到回调函数体的开始
    body_start = content.find('{', chat_idx)
    if body_start > 0:
        brace_count = 0
        in_body = False
        body_end = -1
        for i in range(body_start + 1, len(content)):
            if content[i] == '{':
                brace_count += 1
            if content[i] == '}':
                brace_count -= 1
                if brace_count == 0:
                    body_end = i
                    break
        
        if body_end > 0:
            # 检查是否有 aiFailed 逻辑
            endpoint_content = content[body_start + 1:body_end]
            if 'let aiFailed' in endpoint_content:
                print("Found aiFailed logic, removing...")
                
                # 简化：直接移除 aiFailed 相关逻辑
                # 移除 let aiFailed = false;
                new_content = endpoint_content.replace('  let aiFailed = false;\n', '')
                
                # 移除认证检查逻辑 (在 for await 循环内)
                # 找到并移除 content.includes('Authentication required') 的代码块
                auth_check_start = new_content.find("          // 检查是否是认证错误")
                if auth_check_start > 0:
                    auth_check_end = new_content.find("            } else {", auth_check_start)
                    if auth_check_end > 0:
                        # 找到这个 else 块的结束位置
                        else_end = new_content.find("            }\n          }", auth_check_end)
                        if else_end > 0:
                            # 移除整个认证检查逻辑，替换为简单的 res.write
                            old_auth_block = new_content[auth_check_start:else_end + 14]
                            new_auth_block = '          res.write(`data: ${JSON.stringify({ type: "text", text: content })}\n\n`);'
                            new_content = new_content.replace(old_auth_block, new_auth_block)
                
                # 移除 catch 块中的 aiFailed = true
                new_content = new_content.replace("    aiFailed = true;\n  }\n\n\n  // 如果 AI 调用失败", '  }\n\n  // 发送完成信号\n  res.write(`data: [DONE]\n\n`);\n  res.end();\n}')
                
                # 写回
                content = content[:body_start + 1] + new_content + content[body_end:]
                print("Endpoint rewritten successfully (partial)")

with open('server/index.ts', 'w', encoding='utf-8') as f:
    f.write(content)

print("Revert completed!")
print("WARNING: server/index.ts may still have some fallback logic. Please check manually.")
