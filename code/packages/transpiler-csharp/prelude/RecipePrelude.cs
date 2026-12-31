// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Helpers for the C# that Recipe writes: list access that cannot stop the game, input, moving and path finding. Written by
// hand. `recipe build` puts a copy next to the generated files; do not edit the copy.
#nullable enable
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using System.Linq;
using Godot;

public static class RecipePrelude
{
    /// <summary>Goes up when generated code needs a newer prelude.</summary>
    public const int Version = 2;
    /// <summary>Two directions are "the same way" up to this many degrees apart. A little over 45, because vectors are not exact.</summary>
    public const double SameWay = 45.001;

    /// <summary>For tests and tools: called with (kind, text, node) for every line written and every problem.</summary>
    public static Action<string, string, string>? OnMessage;
    /// <summary>For tests: a clock of their own. Below 0: the real one.</summary>
    public static double Clock = -1.0;

    /// <summary>The way GoTo is following, kept between frames so the path is not searched again every time.</summary>
    public sealed class Walk
    {
        internal List<Vector3> Points = new();
        internal Vector3 Goal;
        internal double NextSearch = -1.0;
        internal bool Straight;
    }

    // ---------------------------------------------------------------- messages

    public static void Write(string text)
    {
        if (OnMessage != null) OnMessage("log", text, "");
        else GD.Print(text);
    }

    /// <summary>Something went wrong in a way the game survives. Names the node, so the editor can find it.</summary>
    public static void Problem(string text, string node)
    {
        if (OnMessage != null) OnMessage("problem", text, node);
        else GD.PushError($"{text} [{node}]");
    }

    // ---------------------------------------------------------------- actors

    /// <summary>The 3D node a script belongs to: the nearest one above it.</summary>
    public static Node3D? ActorOf(Node script)
    {
        Node? node = script.GetParent();
        while (node != null && node is not Node3D) node = node.GetParent();
        if (node == null)
        {
            GD.PushError($"{script.Name} has to be a child of a 3D node.");
            script.SetPhysicsProcess(false);
        }
        return node as Node3D;
    }

    /// <summary>Is there still an actor here? One that was removed counts as none.</summary>
    public static bool Alive([NotNullWhen(true)] Node3D? actor) => actor != null && GodotObject.IsInstanceValid(actor) && !actor.IsQueuedForDeletion();
    public static Node3D? Live(Node3D? actor) => Alive(actor) ? actor : null;
    /// <summary>An actor for a signal, which can also carry none.</summary>
    public static Variant Hand(Node3D? actor) => Alive(actor) ? Variant.From(actor) : default;

    public static bool Exists([NotNullWhen(true)] Node3D? actor, string node)
    {
        if (Alive(actor)) return true;
        Problem("This actor no longer exists.", node);
        return false;
    }

    public static Vector3 Pos(Node3D? actor, string node) => Exists(actor, node) ? actor.GlobalPosition : Vector3.Zero;
    public static Vector3 Forward(Node3D? actor, string node = "") => Exists(actor, node) ? -actor.GlobalBasis.Z.Normalized() : Vector3.Zero;
    public static string NameOf(Node3D? actor, string node) => Exists(actor, node) ? actor.Name.ToString() : "";
    public static bool HasTag(Node3D? actor, string tag, string node) => Exists(actor, node) && actor.IsInGroup(tag);

    public static void Destroy(Node3D? actor)
    {
        if (Alive(actor)) actor.QueueFree();
    }

    /// <summary>On the text object of an actor: the actor itself, or something inside it. One without gets a text above it.</summary>
    public static void SetText(Node3D? actor, string text)
    {
        if (!Alive(actor)) return;
        var label = actor as Label3D ?? actor.FindChildren("*", "Label3D", true, false).OfType<Label3D>().FirstOrDefault();
        if (label == null)
        {
            label = new Label3D { Position = Vector3.Up * 1.2f, Billboard = BaseMaterial3D.BillboardModeEnum.Enabled, FontSize = 64 };
            actor.AddChild(label);
        }
        label.Text = text;
    }

    public static void SetVisible(Node3D? actor, bool on)
    {
        if (Alive(actor)) actor.Visible = on;
    }

    /// <summary>At the end of the frame, so that the scripts can finish what they are doing.</summary>
    public static void RestartLevel(Node script)
    {
        if (OnMessage != null) OnMessage("restart", "", "");
        else script.GetTree().CallDeferred(SceneTree.MethodName.ReloadCurrentScene);
    }

    public static List<Node3D?> FindAll(Node script, string tag) => script.GetTree().GetNodesInGroup(tag).OfType<Node3D>().Where(Alive).Cast<Node3D?>().ToList();
    public static Node3D? FindTag(Node script, string tag) => script.GetTree().GetNodesInGroup(tag).OfType<Node3D>().FirstOrDefault(Alive);

    // ---------------------------------------------------------------- events

    /// <summary>Calls begin when another actor touches this one, and end when the last touch is over.</summary>
    public static void Touch(Node3D me, Action<Node3D>? begin, Action<Node3D>? end)
    {
        if (me == null) return;
        Node3D sensor = me;
        if (me is not Area3D)
        {
            var area = me.FindChildren("*", "Area3D", true, false).OfType<Area3D>().FirstOrDefault();
            if (area != null) sensor = area;
            else if (me is RigidBody3D body)
            {
                body.ContactMonitor = true;
                body.MaxContactsReported = Math.Max(8, body.MaxContactsReported);
            }
            else
            {
                GD.PushWarning($"{me.Name} needs an Area3D as a child to notice when something touches it.");
                return;
            }
        }
        var touching = new Dictionary<Node3D, int>();
        void Enter(Node node)
        {
            var other = OwnerOf(node);
            if (other == null || other == me) return;
            touching[other] = touching.GetValueOrDefault(other) + 1;
            if (touching[other] == 1) begin?.Invoke(other);
        }
        void Leave(Node node)
        {
            var other = OwnerOf(node);
            if (other == null || !touching.TryGetValue(other, out int count)) return;
            touching[other] = count - 1;
            if (count > 1) return;
            touching.Remove(other);
            end?.Invoke(other);
        }
        if (sensor is Area3D zone)
        {
            zone.BodyEntered += Enter;
            zone.BodyExited += Leave;
            zone.AreaEntered += Enter;
            zone.AreaExited += Leave;
        }
        else if (sensor is RigidBody3D rigid)
        {
            rigid.BodyEntered += Enter;
            rigid.BodyExited += Leave;
        }
    }

    /// <summary>An area that is part of a body stands for that body.</summary>
    private static Node3D? OwnerOf(Node node)
    {
        if (node is Area3D)
            for (Node? up = node.GetParent(); up != null; up = up.GetParent())
                if (up is PhysicsBody3D body) return body;
        return node as Node3D;
    }

    // ---------------------------------------------------------------- values as text

    /// <summary>At most 3 decimals, no trailing zeros: the same in every engine.</summary>
    public static string Show(object? value)
    {
        switch (value)
        {
            case null: return "none";
            case string text: return text;
            case bool yes: return yes ? "true" : "false";
            case double number:
                string shown = (Math.Sign(number) * Math.Floor(Math.Abs(number) * 1000.0 + 0.5) / 1000.0).ToString("0.###", CultureInfo.InvariantCulture);
                return shown == "-0" ? "0" : shown;
            case float number: return Show((double)number);
            case Vector2 v: return $"({Show(v.X)}, {Show(v.Y)})";
            case Vector3 v: return $"({Show(v.X)}, {Show(v.Y)}, {Show(v.Z)})";
            case Node3D actor: return Alive(actor) ? actor.Name.ToString() : "none";
            case IDictionary entries: return $"dictionary({string.Join(", ", entries.Cast<object>().Select(e => { dynamic pair = e; return $"{Show((object?)pair.Key)}: {Show((object?)pair.Value)}"; }))})";
            case IEnumerable items: return $"list({string.Join(", ", items.Cast<object?>().Select(Show))})";
            default: return Convert.ToString(value, CultureInfo.InvariantCulture) ?? "none";
        }
    }

    /// <summary>Reads a vector now. C# calls a method on the variable itself, which an input of that method may still change.</summary>
    public static T Now<T>(T value) => value;

    /// <summary>In characters as people count them: an emoji is one.</summary>
    public static int Length(string text) => text.Length - text.Count(char.IsLowSurrogate);
    public static string Join<T>(List<T> items, string between) => string.Join(between, items);

    // ---------------------------------------------------------------- lists and dictionaries

    /// <summary>Is there an item at this position? first is where the list starts counting: 1, or 0 for an array.</summary>
    public static bool Inside<T>(List<T> items, int position, int first, string node)
    {
        if (position >= first && position < items.Count + first) return true;
        Problem($"There is no item {position} in this list, which has {items.Count}.", node);
        return false;
    }

    /// <summary>Reads an item. Outside the list it reports the problem and gives the empty value, so the game goes on.</summary>
    public static T At<T>(List<T> items, int position, int first, string node, T empty = default!) => Inside(items, position, first, node) ? items[position - first] : empty;
    public static T Last<T>(List<T> items, string node, T empty = default!) => At(items, items.Count, 1, node, empty);
    public static T Pick<T>(List<T> items, string node, T empty = default!) => At(items, items.Count > 0 ? GD.RandRange(1, items.Count) : 1, 1, node, empty);

    public static int? Find<T>(List<T> items, T item, int first)
    {
        for (int i = 0; i < items.Count; i++)
            if (Same(items[i], item)) return i + first;
        return null;
    }

    public static void Insert<T>(List<T> items, T item, int position, int first, string node)
    {
        if (position == items.Count + first || Inside(items, position, first, node)) items.Insert(position - first, item);
    }

    public static void Remove<T>(List<T> items, T item)
    {
        if (Find(items, item, 0) is int at) items.RemoveAt(at);
    }

    /// <summary>Takes an entry out and keeps the order of the others, also for entries that come later.</summary>
    public static void Remove<K, V>(Dictionary<K, V> entries, K key) where K : notnull
    {
        if (!entries.Remove(key)) return;
        var rest = entries.ToArray();
        entries.Clear();
        foreach (var (k, v) in rest) entries.Add(k, v);
    }

    public static void RemoveAt<T>(List<T> items, int position, int first, string node)
    {
        if (Inside(items, position, first, node)) items.RemoveAt(position - first);
    }

    /// <summary>Texts in the same order on every computer, whatever its language.</summary>
    public static void Sort<T>(List<T> items)
    {
        if (items is List<string> texts) texts.Sort(CompareTexts);
        else items.Sort();
    }

    /// <summary>By the numbers of the characters, as every engine does. Pairs that stand for one character come after the rest.</summary>
    private static int CompareTexts(string a, string b)
    {
        for (int i = 0; i < a.Length && i < b.Length; i++)
        {
            if (a[i] == b[i]) continue;
            bool pairA = char.IsSurrogate(a[i]), pairB = char.IsSurrogate(b[i]);
            return pairA == pairB ? a[i].CompareTo(b[i]) : pairA ? 1 : -1;
        }
        return a.Length.CompareTo(b.Length);
    }

    public static void Shuffle<T>(List<T> items)
    {
        for (int i = items.Count - 1; i > 0; i--)
        {
            int j = GD.RandRange(0, i);
            (items[i], items[j]) = (items[j], items[i]);
        }
    }

    public static List<K> Keys<K, V>(Dictionary<K, V> entries) where K : notnull => entries.Keys.ToList();
    public static List<V> Values<K, V>(Dictionary<K, V> entries) where K : notnull => entries.Values.ToList();

    /// <summary>Reads an entry that may not be there.</summary>
    public static V? Get<K, V>(Dictionary<K, V> entries, K key) where K : notnull where V : struct => entries.TryGetValue(key, out V value) ? value : null;
    public static V? GetOrNull<K, V>(Dictionary<K, V> entries, K key) where K : notnull => entries.TryGetValue(key, out V? value) ? value : default;

    public static List<T> Copy<T>(List<T> items) => new(items);
    public static List<T> Copy<T>(List<T> items, Converter<T, T> each) => items.ConvertAll(each);
    public static Dictionary<K, V> Copy<K, V>(Dictionary<K, V> entries) where K : notnull => new(entries);
    public static Dictionary<K, V> Copy<K, V>(Dictionary<K, V> entries, Func<V, V> each) where K : notnull => entries.ToDictionary(e => e.Key, e => each(e.Value));

    /// <summary>Equal values. Lists are equal when everything in them is.</summary>
    public static bool Same(object? a, object? b)
    {
        if (a is Node3D or null && b is Node3D or null) return ReferenceEquals(Live(a as Node3D), Live(b as Node3D));
        if (a is IDictionary x && b is IDictionary y) return x.Count == y.Count && x.Keys.Cast<object>().All(k => y.Contains(k) && Same(x[k], y[k]));
        if (a is IList p && b is IList q) return p.Count == q.Count && p.Cast<object?>().Zip(q.Cast<object?>(), Same).All(s => s);
        return Equals(a, b);
    }

    // ---------------------------------------------------------------- numbers

    public static double Div(double a, double b, string node)
    {
        if (b != 0.0) return a / b;
        Problem("Divided by zero. The result is 0.", node);
        return 0.0;
    }

    // Vectors have fewer digits than other numbers, so a very small one can be 0 to them.
    public static Vector2 Div(Vector2 a, double b, string node)
    {
        if (b == 0.0) Problem("Divided by zero. The result is 0.", node);
        var result = a / (float)b;
        return result.IsFinite() ? result : Vector2.Zero;
    }

    public static Vector3 Div(Vector3 a, double b, string node)
    {
        if (b == 0.0) Problem("Divided by zero. The result is 0.", node);
        var result = a / (float)b;
        return result.IsFinite() ? result : Vector3.Zero;
    }

    /// <summary>The rest takes the sign of the divisor, so -1 % 4 is 3 and counting backwards wraps around.</summary>
    public static int Mod(int a, int b, string node)
    {
        if (b != 0) return Mathf.PosMod(a, b);
        Problem("Divided by zero. The result is 0.", node);
        return 0;
    }

    public static double Mod(double a, double b, string node)
    {
        if (b != 0.0) return Mathf.PosMod(a, b);
        Problem("Divided by zero. The result is 0.", node);
        return 0.0;
    }

    public static int Floor(double x) => (int)Math.Floor(x);
    public static int Ceil(double x) => (int)Math.Ceiling(x);
    /// <summary>A half goes away from zero.</summary>
    public static int Round(double x) => (int)Math.Round(x, MidpointRounding.AwayFromZero);

    /// <summary>How often `for i in first to last step step` runs.</summary>
    public static int Rounds(double first, double last, double step, string node)
    {
        if (step == 0.0)
        {
            Problem("A step of 0 would never finish, so the loop was skipped.", node);
            return 0;
        }
        return Math.Max(0, (int)Math.Floor((last - first) / step + 1e-9) + 1);
    }

    /// <summary>Stops a while loop that would freeze the game.</summary>
    public static bool TooLong(int round, string node)
    {
        if (round <= 1000000) return false;
        Problem("This loop ran 1000000 times, so it was stopped.", node);
        return true;
    }

    public static double Rand(double low, double high) => GD.RandRange(low, high);
    public static int RandInt(int low, int high) => high <= low ? low : GD.RandRange(low, high);
    public static bool Chance(double p) => p >= 1.0 || (p > 0.0 && GD.Randf() < p);

    // ---------------------------------------------------------------- vectors

    private static double Angle(double dot, double lengths) => lengths > 0.0 ? Mathf.RadToDeg(Math.Acos(Mathf.Clamp(dot / lengths, -1.0, 1.0))) : 0.0;
    public static double AngleBetween(Vector2 a, Vector2 b) => Angle(a.Dot(b), (double)a.Length() * b.Length());
    public static double AngleBetween(Vector3 a, Vector3 b) => Angle(a.Dot(b), (double)a.Length() * b.Length());

    /// <summary>How far to go towards the goal in this time: the same at any frame rate.</summary>
    public static double EaseAmount(double speed, double time) => 1.0 - Math.Exp(-speed * time);

    // Godot: X right, Y up, -Z forward.
    public static Vector3 Flat(Vector3 v) => new(v.X, 0f, v.Z);
    public static Vector3 FromGround(Vector2 v) => new(v.X, 0f, -v.Y);
    public static Vector2 ToGround(Vector3 v) => new(v.X, -v.Z);

    // ---------------------------------------------------------------- time and input

    public static double Time() => Clock >= 0.0 ? Clock : (double)Engine.GetPhysicsFrames() / Engine.PhysicsTicksPerSecond;
    public static double FrameTime(Node script) => script.GetPhysicsProcessDeltaTime();

    private static readonly Dictionary<string, (Key[] Keys, JoyButton Button, JoyAxis Axis, float Way)> Usual = new()
    {
        ["left"] = (new[] { Key.A, Key.Left }, JoyButton.DpadLeft, JoyAxis.LeftX, -1f),
        ["right"] = (new[] { Key.D, Key.Right }, JoyButton.DpadRight, JoyAxis.LeftX, 1f),
        ["forward"] = (new[] { Key.W, Key.Up }, JoyButton.DpadUp, JoyAxis.LeftY, -1f),
        ["back"] = (new[] { Key.S, Key.Down }, JoyButton.DpadDown, JoyAxis.LeftY, 1f),
        ["jump"] = (new[] { Key.Space }, JoyButton.A, JoyAxis.LeftX, 0f),
        ["fire"] = (Array.Empty<Key>(), JoyButton.X, JoyAxis.LeftX, 0f),
    };

    /// <summary>Gives the usual keys to actions that are not in Project Settings > Input Map.</summary>
    public static void NeedActions(params string[] names)
    {
        foreach (string action in names)
        {
            if (InputMap.HasAction(action)) continue;
            InputMap.AddAction(action);
            if (!Usual.TryGetValue(action, out var usual))
            {
                GD.PushWarning($"There is no input action \"{action}\". Add it in Project Settings > Input Map.");
                continue;
            }
            foreach (Key key in usual.Keys) InputMap.ActionAddEvent(action, new InputEventKey { PhysicalKeycode = key });
            InputMap.ActionAddEvent(action, new InputEventJoypadButton { ButtonIndex = usual.Button });
            if (usual.Way != 0f) InputMap.ActionAddEvent(action, new InputEventJoypadMotion { Axis = usual.Axis, AxisValue = usual.Way });
            if (action == "fire") InputMap.ActionAddEvent(action, new InputEventMouseButton { ButtonIndex = MouseButton.Left });
        }
    }

    public static double Axis(string minus, string plus) => (Input.IsActionPressed(plus) ? 1.0 : 0.0) - (Input.IsActionPressed(minus) ? 1.0 : 0.0);
    public static Vector2 DirectionFromKeys(string left, string right, string back, string forward) => new Vector2((float)Axis(left, right), (float)Axis(back, forward)).LimitLength(1f);

    // ---------------------------------------------------------------- moving

    /// <summary>Stops at walls, and slides along them with what is left of the way.</summary>
    public static void Move(Node3D me, Vector3 by)
    {
        if (!Alive(me)) return;
        if (me is not PhysicsBody3D body)
        {
            me.GlobalPosition += by;
            return;
        }
        for (int attempt = 0; attempt < 4; attempt++)
        {
            var hit = body.MoveAndCollide(by);
            if (hit == null) return;
            by = hit.GetRemainder().Slide(hit.GetNormal());
            if (by.Length() < 0.0001f) return;
        }
    }

    public static void LookAt(Node3D me, Vector3 target)
    {
        if (!Alive(me)) return;
        var way = Flat(target - me.GlobalPosition);
        if (way.Length() <= 0.0001f) return;
        var size = me.Scale;
        me.GlobalBasis = Basis.LookingAt(way);
        me.Scale = size;
    }

    public static double DistanceTo(Node3D me, Vector3 target) => Alive(me) ? Flat(target - me.GlobalPosition).Length() : 0.0;
    public static bool IsFacing(Node3D me, Vector3 target) => Alive(me) && AngleBetween(Flat(Forward(me)), Flat(target - me.GlobalPosition)) <= SameWay;

    public static void GoToward(Node3D me, Vector3 target, double speed, double time)
    {
        if (Alive(me)) Move(me, Vector3.Zero.MoveToward(Flat(target - me.GlobalPosition), (float)Math.Max(0.0, speed * time)));
    }

    public static void GoAwayFrom(Node3D me, Vector3 target, double speed, double time)
    {
        if (Alive(me)) Move(me, Flat(me.GlobalPosition - target).Normalized() * (float)(speed * time));
    }

    public static void WalkWithKeys(Node3D me, string left, string right, string back, string forward, double speed, double time) => Move(me, FromGround(DirectionFromKeys(left, right, back, forward)) * (float)(speed * time));

    /// <summary>The points from here to there on the navigation mesh, without the first. Without a mesh or a way: empty.</summary>
    public static List<Vector3> NavPath(Node3D me, Vector3 from, Vector3 goal)
    {
        var points = Search(me, from, goal);
        return points.Count > 0 && points[^1].DistanceTo(goal) < 1f ? points : new();
    }

    private static List<Vector3> Search(Node3D me, Vector3 from, Vector3 goal)
    {
        var map = me.GetWorld3D().NavigationMap;
        if (NavigationServer3D.MapGetIterationId(map) == 0 || NavigationServer3D.MapGetRegions(map).Count == 0) return new();
        return NavigationServer3D.MapGetPath(map, from, goal, true).Skip(1).ToList();
    }

    /// <summary>Walks around obstacles. The way is searched again when the goal moved or there was none, at most four times a second.</summary>
    public static bool GoTo(Node3D me, Walk walk, Vector3 goal, double speed, double time)
    {
        if (!Alive(me)) return false;
        double now = Time();
        if (walk.NextSearch < 0.0 || (now >= walk.NextSearch && (walk.Straight || walk.Goal.DistanceTo(goal) > 0.01f)))
        {
            walk.Goal = goal;
            walk.NextSearch = now + 0.25;
            walk.Points = Search(me, me.GlobalPosition, goal);
            // No navigation mesh in this level, or not ready yet: walk straight there.
            walk.Straight = walk.Points.Count == 0;
            if (walk.Straight) walk.Points.Add(goal);
        }
        double left = speed * time;
        while (left > 0.0 && walk.Points.Count > 0)
        {
            // Path points lie on the floor and an actor's position is its middle, so only the way along the ground counts.
            var way = Flat(walk.Points[0] - me.GlobalPosition);
            Move(me, way.LimitLength((float)left));
            if (way.Length() <= left) walk.Points.RemoveAt(0);
            left -= way.Length();
        }
        bool there = Flat(goal - me.GlobalPosition).Length() < 0.01f;
        if (there) walk.NextSearch = -1.0;
        return there;
    }

    /// <summary>
    /// The shortest way over a grid whose cells start at (1, 1), moving in 4 directions. Neighbours are tried in the order right,
    /// left, forward, back, so every engine finds the same one among equally short ways.
    /// </summary>
    public static List<Vector2> GridPath(Vector2 from, Vector2 goal, Vector2 size, List<Vector2> walls)
    {
        static Vector2I Cell(Vector2 v) => new(Round(v.X), Round(v.Y));
        var result = new List<Vector2>();
        var area = new Rect2I(Vector2I.One, Cell(size));
        Vector2I start = Cell(from), end = Cell(goal);
        if (!area.HasPoint(start) || !area.HasPoint(end) || start == end) return result;
        var came = new Dictionary<Vector2I, Vector2I>();
        foreach (var wall in walls) came[Cell(wall)] = default;
        if (came.ContainsKey(end)) return result;
        came[start] = start;
        var queue = new Queue<Vector2I>();
        queue.Enqueue(start);
        while (queue.Count > 0 && !came.ContainsKey(end))
        {
            var cell = queue.Dequeue();
            foreach (var step in new Vector2I[] { new(1, 0), new(-1, 0), new(0, 1), new(0, -1) })
                if (area.HasPoint(cell + step) && came.TryAdd(cell + step, cell)) queue.Enqueue(cell + step);
        }
        if (!came.ContainsKey(end)) return result;
        for (var cell = end; cell != start; cell = came[cell]) result.Add(cell);
        result.Reverse();
        return result;
    }
}
