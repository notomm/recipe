// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

using Godot;

/// <summary>Lets the test scripts, which are GDScript, reach the C# prelude.</summary>
public partial class Bridge : RefCounted
{
    public void Listen(Callable listener) => RecipePrelude.OnMessage = (kind, text, node) => listener.Call(kind, text, node);
    public void Quiet() => RecipePrelude.OnMessage = null;
    public void SetClock(double time) => RecipePrelude.Clock = time;
}
