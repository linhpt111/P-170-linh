"""Conversations and chat messages.

One slice of AgentRepository; mixed into it in persistence.py.
"""

from __future__ import annotations

from typing import Any

from src.agents.db.rows import (
    _conversation_from_row,
    _json,
    _message_from_row,
)
from src.models.schemas import (
    ChatMessage,
    Conversation,
)


class ChatMixin:
    def save_conversation(self, conversation: Conversation) -> Conversation:
        with self._write() as connection:
            connection.execute(
                """
                INSERT INTO conversations (
                    id, user_id, workspace_id, title, created_at, updated_at, metadata_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    workspace_id = excluded.workspace_id,
                    title = excluded.title,
                    updated_at = excluded.updated_at,
                    metadata_json = excluded.metadata_json
                """,
                (
                    conversation.id,
                    conversation.user_id,
                    conversation.workspace_id,
                    conversation.title,
                    conversation.created_at,
                    conversation.updated_at,
                    _json(conversation.metadata),
                ),
            )
        return conversation

    def get_conversation(self, conversation_id: str) -> Conversation | None:
        with self._read() as connection:
            row = connection.execute(
                """
                SELECT c.*, COUNT(m.id) AS message_count
                FROM conversations c
                LEFT JOIN chat_messages m ON m.conversation_id = c.id
                WHERE c.id = ?
                GROUP BY c.id
                """,
                (conversation_id,),
            ).fetchone()
        return _conversation_from_row(row) if row else None

    def list_conversations(
        self,
        user_id: str,
        limit: int = 50,
        offset: int = 0,
        workspace_id: str | None = None,
    ) -> list[Conversation]:
        query = """
            SELECT c.*, COUNT(m.id) AS message_count
            FROM conversations c
            LEFT JOIN chat_messages m ON m.conversation_id = c.id
            WHERE c.user_id = ?
        """
        parameters: list[Any] = [user_id]
        if workspace_id:
            query += " AND c.workspace_id = ?"
            parameters.append(workspace_id)
        query += " GROUP BY c.id ORDER BY c.updated_at DESC LIMIT ? OFFSET ?"
        parameters.extend([limit, offset])
        with self._read() as connection:
            rows = connection.execute(query, parameters).fetchall()
        return [_conversation_from_row(row) for row in rows]

    def save_chat_message(self, message: ChatMessage) -> ChatMessage:
        with self._write() as connection:
            connection.execute(
                """
                INSERT INTO chat_messages (
                    id, conversation_id, role, content, run_id, created_at, metadata_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    message.id,
                    message.conversation_id,
                    message.role,
                    message.content,
                    message.run_id,
                    message.created_at,
                    _json(message.metadata),
                ),
            )
            connection.execute(
                "UPDATE conversations SET updated_at = ? WHERE id = ?",
                (message.created_at, message.conversation_id),
            )
        return message

    def list_chat_messages(
        self,
        conversation_id: str,
        limit: int = 200,
        offset: int = 0,
    ) -> list[ChatMessage]:
        with self._read() as connection:
            rows = connection.execute(
                """
                SELECT * FROM (
                    SELECT * FROM chat_messages
                    WHERE conversation_id = ?
                    ORDER BY created_at DESC
                    LIMIT ? OFFSET ?
                ) recent_messages
                ORDER BY created_at ASC
                """,
                (conversation_id, limit, offset),
            ).fetchall()
        return [_message_from_row(row) for row in rows]
