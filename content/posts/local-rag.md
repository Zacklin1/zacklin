---
id: local-rag
title: "我用 300 行代码，搭了一个够用的本地 RAG"
topic: "AI"
date: 2026-11-11
read: 3
tags: ["RAG", "LLM2"]
excerpt: "不接向量数据库，不引入编排框架，只用 Python、SQLite 和一个本地模型，把“文档问答”这件事跑通。"
draft: false
---
我想做一个“能回答问题”的本地知识库。需求很朴素：丢进去几十份 Markdown 和 PDF，然后用自然语言提问，答案要带上出处。

网上很多教程一上来就是 LangChain、向量数据库、编排平台。不是它们不好，而是对于一个个人项目来说，这些东西的抽象层太厚了。我更想先看清楚 RAG 的每一颗齿轮。

## 先定义“够用”

在写代码之前，我给自己定了四条标准：

- 文档不出本机，模型也尽量本地运行。
- 能回答事实性问题，并且给出引用片段。
- 新增文档只需要一条命令，不需要重建整个系统。
- 总代码量控制在一个下午能读完的范围内。

这四条把很多“企业级能力”排除在外，也让实现变得非常轻。

## 四步闭环

### 1. 切块：别让一段话失去上下文

我按标题层级切分，再对过长的段落做二次切分。每块保留文件路径、标题和行号，这些元数据后面会变成引用。

```
def chunk(text, size=800, overlap=120):
    paragraphs = [p.strip() for p in text.split("\n\n") if p.strip()]
    buffer, chunks = "", []

    for paragraph in paragraphs:
        if len(buffer) + len(paragraph) <= size:
            buffer += "\n\n" + paragraph
            continue
        if buffer:
            chunks.append(buffer.strip())
        buffer = paragraph[-overlap:] + "\n\n" + paragraph

    if buffer:
        chunks.append(buffer.strip())
    return chunks
```

### 2. 向量化：小而稳就好

我用一个本地 embedding 模型，把每个块变成向量。对于个人知识库，检索质量更多取决于切块方式和查询改写，而不是向量维度有多高。

### 3. 存储：一个文件就够了

SQLite 加上 `sqlite-vec` 扩展，所有数据都在一个 `.db` 文件里。没有额外服务，备份就是复制文件。

```
def search(question, k=5):
    q = embed(question)
    return db.execute(
        """
        SELECT text, path, line, distance
        FROM chunks
        WHERE embedding MATCH ?
        ORDER BY distance
        LIMIT ?
        """,
        (q, k),
    ).fetchall()
```

### 4. 生成：把上下文和规矩一起给它

提示词只做三件事：限定回答范围、要求引用编号、找不到就说找不到。最后一条尤其重要，它能挡掉大部分一本正经的胡说八道。

## 检索质量，比模型大小更重要

我最初把所有精力放在换更大的模型上，效果提升很有限。真正让回答变好的，是三个小改动：

- 把用户的问题改写成两个检索式，一个偏关键词，一个偏语义。
- 相邻的块做少量重叠，避免答案被切断。
- 检索后按文件聚合，避免五个片段全来自同一段话。

:::callout[经验]
RAG 的上限通常由检索决定。模型只负责把找到的材料组织成话；如果材料本身就不对，再大的模型也只能更流畅地答错。
:::

## 我踩过的三个坑

**坑一：切得太碎。** 一块 200 字看起来很精确，但模型拿到的上下文不足，回答会变得断章取义。

**坑二：没有评估集。** 前两周全靠“感觉还行”，后来攒了 30 个真实问题，才发现某一类文档的召回率低得离谱。

**坑三：忽略冷启动。** 第一次提问要等模型加载十秒，体验直接归零。后来改成启动时预热，才像回事。

## 什么时候不值得自己写

如果你需要多租户、权限隔离、复杂的数据同步和可视化管理，自己造轮子的成本会迅速失控。这时候用成熟平台更划算。

但如果只是想让自己的笔记“活过来”，一个三百行的脚本足够。先把闭环跑通，再决定哪些地方值得加复杂度。
