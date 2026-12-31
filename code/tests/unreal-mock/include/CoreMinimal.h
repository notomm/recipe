// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Stand-ins for the parts of Unreal the generated code touches, just real enough to run scripts in a test without the engine.
// Signatures follow Unreal's. Where Unreal differs from plain C++ in a way that matters (strings that ignore capitals, vectors
// that start with rubbish), the stand-in differs in the same way. This is no replacement for compiling with Unreal itself.
#pragma once

#include <algorithm>
#include <cmath>
#include <cstdarg>
#include <cstdint>
#include <cwchar>
#include <cwctype>
#include <functional>
#include <initializer_list>
#include <iostream>
#include <memory>
#include <optional>
#include <random>
#include <string>
#include <type_traits>
#include <utility>
#include <vector>

using int32 = std::int32_t;
using uint32 = std::uint32_t;
using uint8 = std::uint8_t;
using TCHAR = wchar_t;
#define TEXT(X) L##X
#define INDEX_NONE (-1)
#define UE_DOUBLE_PI (3.141592653589793238462643383279502884197169399)
#define MYGAME_API
#define UCLASS(...)
#define UENUM(...)
#define UPROPERTY(...)
#define UFUNCTION(...)
#define GENERATED_BODY() public: using Super = UActorComponent; private:
enum EForceInit { ForceInit };
namespace ESearchCase { enum Type { CaseSensitive, IgnoreCase }; }

class FString
{
	std::wstring S;
public:
	FString() = default;
	FString(const TCHAR* In) : S(In) {}
	explicit FString(std::wstring In) : S(std::move(In)) {}
	const TCHAR* operator*() const { return S.c_str(); }
	const std::wstring& Std() const { return S; }
	int32 Len() const { return static_cast<int32>(S.size()); }
	bool IsEmpty() const { return S.empty(); }
	FString operator+(const FString& O) const { return FString(S + O.S); }
	FString operator+(const TCHAR* O) const { return FString(S + O); }
	FString& operator+=(const FString& O) { S += O.S; return *this; }
	static std::wstring Lower(std::wstring In) { for (auto& C : In) { C = static_cast<wchar_t>(std::towlower(static_cast<wint_t>(C))); } return In; }
	bool operator==(const FString& O) const { return Lower(S) == Lower(O.S); } // like Unreal: ignores capitals
	bool Equals(const FString& O, ESearchCase::Type Case = ESearchCase::CaseSensitive) const { return Case == ESearchCase::CaseSensitive ? S == O.S : *this == O; }
	int32 Compare(const FString& O, ESearchCase::Type Case = ESearchCase::CaseSensitive) const { return Case == ESearchCase::CaseSensitive ? S.compare(O.S) : Lower(S).compare(Lower(O.S)); }
	bool Contains(const FString& O, ESearchCase::Type Case = ESearchCase::IgnoreCase) const { return Case == ESearchCase::CaseSensitive ? S.find(O.S) != std::wstring::npos : Lower(S).find(Lower(O.S)) != std::wstring::npos; }
	bool EndsWith(const TCHAR* O) const { const std::wstring T(O); return S.size() >= T.size() && S.compare(S.size() - T.size(), T.size(), T) == 0; }
	void LeftChopInline(int32 Count) { S.resize(S.size() - static_cast<std::size_t>(Count)); }
	FString ToUpper() const { std::wstring T = S; for (auto& C : T) { C = static_cast<wchar_t>(std::towupper(static_cast<wint_t>(C))); } return FString(T); }
	FString ToLower() const { return FString(Lower(S)); }
	auto begin() const { return S.begin(); }
	auto end() const { return S.end(); }
	static FString Printf(const TCHAR* Format, ...)
	{
		std::wstring F(Format);
		for (std::size_t At = 0; (At = F.find(L"%s", At)) != std::wstring::npos; At += 3) { F.replace(At, 2, L"%ls"); }
		wchar_t Buffer[4096];
		va_list Args;
		va_start(Args, Format);
		std::vswprintf(Buffer, 4096, F.c_str(), Args);
		va_end(Args);
		return FString(Buffer);
	}
	template <typename Range> static FString Join(const Range& Items, const TCHAR* Between)
	{
		std::wstring Out;
		bool bFirst = true;
		for (const FString& Item : Items) { if (!bFirst) { Out += Between; } Out += Item.S; bFirst = false; }
		return FString(Out);
	}
};
inline FString operator+(const TCHAR* A, const FString& B) { return FString(A) + B; }

class FName
{
	std::wstring S;
public:
	FName() = default;
	explicit FName(const TCHAR* In) : S(FString::Lower(In)) {}
	bool operator==(const FName& O) const { return S == O.S; }
};

struct FVector2D
{
	double X, Y;
	FVector2D() {} // like Unreal: not set
	FVector2D(double InX, double InY) : X(InX), Y(InY) {}
	static const FVector2D ZeroVector;
	FVector2D operator+(const FVector2D& O) const { return { X + O.X, Y + O.Y }; }
	FVector2D operator-(const FVector2D& O) const { return { X - O.X, Y - O.Y }; }
	FVector2D operator-() const { return { -X, -Y }; }
	FVector2D operator*(double N) const { return { X * N, Y * N }; }
	FVector2D operator/(double N) const { return { X / N, Y / N }; }
	FVector2D& operator+=(const FVector2D& O) { X += O.X; Y += O.Y; return *this; }
	FVector2D& operator-=(const FVector2D& O) { X -= O.X; Y -= O.Y; return *this; }
	bool operator==(const FVector2D& O) const { return X == O.X && Y == O.Y; }
	bool operator!=(const FVector2D& O) const { return !(*this == O); }
	double Size() const { return std::sqrt(X * X + Y * Y); }
	static double DotProduct(const FVector2D& A, const FVector2D& B) { return A.X * B.X + A.Y * B.Y; }
};
inline const FVector2D FVector2D::ZeroVector(0.0, 0.0);
inline FVector2D operator*(double N, const FVector2D& V) { return V * N; }

struct FRotator { double Yaw = 0.0; };
struct FVector
{
	double X, Y, Z;
	FVector() {} // like Unreal: not set
	FVector(double InX, double InY, double InZ) : X(InX), Y(InY), Z(InZ) {}
	static const FVector ZeroVector, UpVector, RightVector, ForwardVector;
	FVector operator+(const FVector& O) const { return { X + O.X, Y + O.Y, Z + O.Z }; }
	FVector operator-(const FVector& O) const { return { X - O.X, Y - O.Y, Z - O.Z }; }
	FVector operator-() const { return { -X, -Y, -Z }; }
	FVector operator*(double N) const { return { X * N, Y * N, Z * N }; }
	FVector operator/(double N) const { return { X / N, Y / N, Z / N }; }
	FVector& operator+=(const FVector& O) { X += O.X; Y += O.Y; Z += O.Z; return *this; }
	FVector& operator-=(const FVector& O) { X -= O.X; Y -= O.Y; Z -= O.Z; return *this; }
	bool operator==(const FVector& O) const { return X == O.X && Y == O.Y && Z == O.Z; }
	bool operator!=(const FVector& O) const { return !(*this == O); }
	double Size() const { return std::sqrt(X * X + Y * Y + Z * Z); }
	FRotator Rotation() const { return { std::atan2(Y, X) }; }
	static double DotProduct(const FVector& A, const FVector& B) { return A.X * B.X + A.Y * B.Y + A.Z * B.Z; }
	static FVector CrossProduct(const FVector& A, const FVector& B) { return { A.Y * B.Z - A.Z * B.Y, A.Z * B.X - A.X * B.Z, A.X * B.Y - A.Y * B.X }; }
};
inline const FVector FVector::ZeroVector(0.0, 0.0, 0.0);
inline const FVector FVector::UpVector(0.0, 0.0, 1.0);
inline const FVector FVector::RightVector(0.0, 1.0, 0.0);
inline const FVector FVector::ForwardVector(1.0, 0.0, 0.0);
inline FVector operator*(double N, const FVector& V) { return V * N; }

template <typename T>
class TOptional
{
	std::optional<T> V;
public:
	TOptional() = default;
	TOptional(const T& In) : V(In) {}
	TOptional(T&& In) : V(std::move(In)) {}
	bool IsSet() const { return V.has_value(); }
	const T& GetValue() const { if (!V) { std::cerr << "TOptional read while empty\n"; std::abort(); } return *V; }
	T& GetValue() { if (!V) { std::cerr << "TOptional read while empty\n"; std::abort(); } return *V; }
};

template <typename T>
class TArray
{
	// Not std::vector<bool>, which has no real elements.
	struct Box { T V; };
	std::vector<Box> V;
	void Check(int32 I) const { if (!IsValidIndex(I)) { std::cerr << "Array index out of bounds: " << I << "\n"; std::abort(); } }
public:
	TArray() = default;
	TArray(std::initializer_list<T> In) { for (const T& X : In) { V.push_back({ X }); } }
	int32 Num() const { return static_cast<int32>(V.size()); }
	bool IsValidIndex(int32 I) const { return I >= 0 && I < Num(); }
	T& operator[](int32 I) { Check(I); return V[static_cast<std::size_t>(I)].V; }
	const T& operator[](int32 I) const { Check(I); return V[static_cast<std::size_t>(I)].V; }
	int32 Add(const T& X) { V.push_back({ X }); return Num() - 1; }
	void Insert(const T& X, int32 I) { V.insert(V.begin() + I, { X }); }
	void RemoveAt(int32 I) { Check(I); V.erase(V.begin() + I); }
	void Empty() { V.clear(); }
	void Init(const T& X, int32 N) { V.assign(static_cast<std::size_t>(N), { X }); }
	void Swap(int32 A, int32 B) { std::swap((*this)[A], (*this)[B]); }
	void Sort() { std::sort(V.begin(), V.end(), [](const Box& A, const Box& B) { return A.V < B.V; }); }
	template <typename F> void Sort(F Less) { std::sort(V.begin(), V.end(), [&](const Box& A, const Box& B) { return Less(A.V, B.V); }); }
	template <typename It, typename R> struct Iter { It I; R& operator*() const { return I->V; } Iter& operator++() { ++I; return *this; } bool operator!=(const Iter& O) const { return I != O.I; } };
	auto begin() { return Iter<typename std::vector<Box>::iterator, T>{ V.begin() }; }
	auto end() { return Iter<typename std::vector<Box>::iterator, T>{ V.end() }; }
	auto begin() const { return Iter<typename std::vector<Box>::const_iterator, const T>{ V.begin() }; }
	auto end() const { return Iter<typename std::vector<Box>::const_iterator, const T>{ V.end() }; }
};

template <typename K, typename V> struct TPair { K Key; V Value; TPair(const K& InKey, const V& InValue) : Key(InKey), Value(InValue) {} };
template <typename K, typename V>
class TMap
{
	std::vector<TPair<K, V>> E;
public:
	TMap() = default;
	TMap(std::initializer_list<TPair<K, V>> In) { for (const auto& X : In) { Add(X.Key, X.Value); } }
	int32 Num() const { return static_cast<int32>(E.size()); }
	const V* Find(const K& Key) const { for (const auto& X : E) { if (X.Key == Key) { return &X.Value; } } return nullptr; }
	V* Find(const K& Key) { for (auto& X : E) { if (X.Key == Key) { return &X.Value; } } return nullptr; }
	bool Contains(const K& Key) const { return Find(Key) != nullptr; }
	V& Add(const K& Key, const V& Value) { if (V* X = Find(Key)) { *X = Value; return *X; } E.emplace_back(Key, Value); return E.back().Value; }
	int32 Remove(const K& Key) { for (auto I = E.begin(); I != E.end(); ++I) { if (I->Key == Key) { E.erase(I); return 1; } } return 0; }
	void Empty() { E.clear(); }
	auto begin() const { return E.begin(); }
	auto end() const { return E.end(); }
};

struct FMath
{
	static std::mt19937& Engine() { static std::mt19937 E(7); return E; }
	template <typename T> static T Abs(T A) { return A < T(0) ? -A : A; }
	template <typename T> static T Min(T A, T B) { return A < B ? A : B; }
	template <typename T> static T Max(T A, T B) { return A > B ? A : B; }
	static int32 FloorToInt32(double A) { return static_cast<int32>(std::floor(A)); }
	static int32 CeilToInt32(double A) { return static_cast<int32>(std::ceil(A)); }
	static double FloorToDouble(double A) { return std::floor(A); }
	static double Sqrt(double A) { return std::sqrt(A); }
	static double Pow(double A, double B) { return std::pow(A, B); }
	static double Exp(double A) { return std::exp(A); }
	static double Sin(double A) { return std::sin(A); }
	static double Cos(double A) { return std::cos(A); }
	static double Acos(double A) { return std::acos(A); }
	static double Atan2(double A, double B) { return std::atan2(A, B); }
	static double DegreesToRadians(double A) { return A * (UE_DOUBLE_PI / 180.0); }
	static double RadiansToDegrees(double A) { return A * (180.0 / UE_DOUBLE_PI); }
	static float FRand() { return static_cast<float>(Engine()() % 32768) / 32767.0f; } // like Unreal: 1 is possible
	static int32 RandRange(int32 A, int32 B) { return A + static_cast<int32>(Engine()() % static_cast<uint32>(B - A + 1)); }
};

/** What a script wrote and what went wrong, in order. The test reads it. */
struct FMockLog { static std::vector<std::wstring>& Lines() { static std::vector<std::wstring> L; return L; } static std::vector<std::wstring>& Errors() { static std::vector<std::wstring> L; return L; } };
enum class EMockVerbosity { Log, Display, Error };
inline void MockLog(EMockVerbosity Level, const FString& Text) { (Level == EMockVerbosity::Error ? FMockLog::Errors() : FMockLog::Lines()).push_back(Text.Std()); }
#define DEFINE_LOG_CATEGORY_STATIC(Name, Default, Compiled)
#define UE_LOG(Category, Verbosity, Format, ...) MockLog(EMockVerbosity::Verbosity, FString::Printf(Format, __VA_ARGS__))

class UObject
{
public:
	virtual ~UObject() = default;
	const UObject* GetOutermost() const { return this; }
	FString GetName() const { return FString(); }
};
template <typename T>
class TObjectPtr
{
	T* P = nullptr;
public:
	TObjectPtr() = default;
	TObjectPtr(std::nullptr_t) {}
	TObjectPtr(T* In) : P(In) {}
	T* Get() const { return P; }
	operator T*() const { return P; }
	T* operator->() const { return P; }
	explicit operator bool() const { return P != nullptr; }
	bool operator==(const TObjectPtr& O) const { return P == O.P; }
};
class AActor;
bool IsValid(const AActor* Actor);

#define MOCK_DELEGATE(Name, ...) \
	struct Name \
	{ \
		std::vector<std::function<void(__VA_ARGS__)>> Listeners; \
		template <typename... A> void Broadcast(A&&... Args) const { for (const auto& L : Listeners) { L(Args...); } } \
	}
template <typename Signature> class TMulticastDelegate;
template <typename... P>
class TMulticastDelegate<void(P...)>
{
	std::vector<std::pair<const void*, std::function<void(P...)>>> Listeners;
public:
	template <typename C> void AddUObject(C* Object, void (C::*Method)(P...)) { Listeners.push_back({ Object, [Object, Method](P... A) { (Object->*Method)(A...); } }); }
	void RemoveAll(const void* Object) { Listeners.erase(std::remove_if(Listeners.begin(), Listeners.end(), [Object](const auto& L) { return L.first == Object; }), Listeners.end()); }
	void Broadcast(P... A) const { const auto Now = Listeners; for (const auto& L : Now) { L.second(A...); } }
};
#define DECLARE_DYNAMIC_MULTICAST_DELEGATE(Name) MOCK_DELEGATE(Name)
#define DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(Name, T1, N1) MOCK_DELEGATE(Name, T1)
#define DECLARE_DYNAMIC_MULTICAST_DELEGATE_TwoParams(Name, T1, N1, T2, N2) MOCK_DELEGATE(Name, T1, T2)
#define DECLARE_DYNAMIC_MULTICAST_DELEGATE_ThreeParams(Name, T1, N1, T2, N2, T3, N3) MOCK_DELEGATE(Name, T1, T2, T3)
#define DECLARE_DYNAMIC_MULTICAST_DELEGATE_FourParams(Name, T1, N1, T2, N2, T3, N3, T4, N4) MOCK_DELEGATE(Name, T1, T2, T3, T4)
